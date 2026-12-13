// Drift — Mac focus sessions
//
// Drift for Mac verifies a task by watching the work with Apple's on-device
// model. The evidence (front app, window titles, hosts, on-screen text) never
// leaves the Mac, so this function cannot judge it. It holds the clock and the
// payout rules instead — see schema_v28_mac_focus_sessions.sql for the why.
//
// POST { action: "start", taskId }
//   → { sessionId, startedAt, requiredSeconds }
// POST { action: "claim", sessionId, onTaskSeconds, summary?, tzOffsetMin? }
//   → { verified: true, credits, xp, onTaskSeconds }
//   → 422 { error: "not_enough_focus", requiredSeconds, onTaskSeconds }
//   → 402 { error: "free_limit", limit }
//
// SECURITY
//  - mac_focus_sessions and tasks.verified_at are written with the service
//    role only. The user's JWT is used solely to identify the caller.
//  - Claimed on-task time is capped at server wall time since `start`.
//  - Credits are recomputed here (capReward), never taken from the request.
//  - Child accounts are refused: their tasks go through a parent's approval
//    (approve-child-task), which the Mac app does not implement yet.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Share of the task's length that must be judged on-task before it pays.
const REQUIRED_FRACTION = 0.8;
const REQUIRED_MIN_SEC  = 60;
const REQUIRED_MAX_SEC  = 150 * 60;
const MAX_STARTS_PER_HOUR = 20;
const SESSION_TTL_MS = 12 * 3_600_000;

// Mirrors Drift.jsx (capReward / freeTierCredits). Keep in step.
const FREE_TIER_MULTIPLIER = 0.6;
const MAX_REWARD_RATIO = 0.5;
const MIN_REWARD_RATIO = 0.25;
const MAX_REWARD_MINUTES = 60;
const FREE_DAILY_TASKS_DEFAULT = 1;

function capReward(credits: number, mins: number): number {
  const floor = Math.max(1, Math.ceil(mins * MIN_REWARD_RATIO));
  const cap = Math.max(1, Math.floor(mins * MAX_REWARD_RATIO));
  return Math.min(MAX_REWARD_MINUTES, Math.max(floor, Math.min(credits, cap)));
}
function freeTierCredits(mins: number) {
  const credits = capReward(Math.max(1, Math.round(mins * FREE_TIER_MULTIPLIER)), mins);
  return { credits, xp: Math.max(5, Math.round(credits * 0.6 + 8)) };
}
function requiredSeconds(mins: number): number {
  return Math.min(REQUIRED_MAX_SEC, Math.max(REQUIRED_MIN_SEC, Math.round(mins * 60 * REQUIRED_FRACTION)));
}

// Same as verify-task: start of the caller's local day, offset clamped to
// real timezones.
function localDayStartIso(tzOffsetMin: unknown, now = new Date()): string {
  const raw = Number(tzOffsetMin);
  const off = Number.isFinite(raw) ? Math.max(-840, Math.min(720, Math.round(raw))) : 0;
  const local = new Date(now.getTime() - off * 60_000);
  local.setUTCHours(0, 0, 0, 0);
  return new Date(local.getTime() + off * 60_000).toISOString();
}

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...cors, "Content-Type": "application/json" } });

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "unauthorized" }, 401);
    const userClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: authHeader } } },
    );
    const { data: { user }, error: authErr } = await userClient.auth.getUser();
    if (authErr || !user) return json({ error: "unauthorized" }, 401);

    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!serviceKey) {
      console.error("mac-focus: SUPABASE_SERVICE_ROLE_KEY missing");
      return json({ error: "server_misconfigured" }, 500);
    }
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, serviceKey, {
      auth: { persistSession: false },
    });

    const { data: prof } = await admin
      .from("profiles").select("account_type").eq("id", user.id).maybeSingle();
    if (prof?.account_type === "child") return json({ error: "child_account" }, 403);

    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }

    // ── start ────────────────────────────────────────────────
    if (body.action === "start") {
      const taskId = String(body.taskId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(taskId)) return json({ error: "invalid_task" }, 400);

      const hourAgo = new Date(Date.now() - 3_600_000).toISOString();
      const { count } = await admin.from("mac_focus_sessions")
        .select("*", { count: "exact", head: true })
        .eq("user_id", user.id).gte("started_at", hourAgo);
      if ((count ?? 0) >= MAX_STARTS_PER_HOUR) return json({ error: "rate_limit" }, 429);

      const { data: task } = await admin.from("tasks")
        .select("id, minutes, done, deleted_at, verified_at")
        .eq("id", taskId).eq("user_id", user.id).maybeSingle();
      if (!task || task.deleted_at) return json({ error: "task_not_found" }, 404);
      if (task.done || task.verified_at) return json({ error: "already_verified" }, 409);

      const { data: row, error } = await admin.from("mac_focus_sessions")
        .insert({ user_id: user.id, task_id: taskId })
        .select("id, started_at").single();
      if (error || !row) {
        console.error("mac-focus start insert failed:", error?.code || "unknown");
        return json({ error: "start_failed" }, 500);
      }
      return json({
        sessionId: row.id,
        startedAt: row.started_at,
        requiredSeconds: requiredSeconds(Number(task.minutes) || 0),
      });
    }

    // ── claim ────────────────────────────────────────────────
    if (body.action === "claim") {
      const sessionId = String(body.sessionId ?? "");
      if (!/^[0-9a-f-]{36}$/i.test(sessionId)) return json({ error: "invalid_session" }, 400);

      const { data: sess } = await admin.from("mac_focus_sessions")
        .select("id, task_id, started_at, claimed_at")
        .eq("id", sessionId).eq("user_id", user.id).maybeSingle();
      if (!sess) return json({ error: "session_not_found" }, 404);
      if (sess.claimed_at) return json({ error: "already_claimed" }, 409);

      const startedMs = Date.parse(sess.started_at);
      const elapsedSec = Math.max(0, Math.floor((Date.now() - startedMs) / 1000));
      if (Date.now() - startedMs > SESSION_TTL_MS) return json({ error: "session_expired" }, 410);

      const { data: task } = await admin.from("tasks")
        .select("id, minutes, credits, xp, done, deleted_at, verified_at, verify_attempts")
        .eq("id", sess.task_id).eq("user_id", user.id).maybeSingle();
      if (!task || task.deleted_at) return json({ error: "task_not_found" }, 404);
      if (task.done || task.verified_at) return json({ error: "already_verified" }, 409);

      const mins = Number(task.minutes) || 0;
      const reported = Math.max(0, Math.floor(Number(body.onTaskSeconds) || 0));
      const onTask = Math.min(reported, elapsedSec);
      const required = requiredSeconds(mins);
      if (onTask < required) {
        return json({ error: "not_enough_focus", requiredSeconds: required, onTaskSeconds: onTask }, 422);
      }

      // Free allowance: same rule and same ledger as verify-task.
      const { data: isPro } = await admin.rpc("is_pro", { p_uid: user.id });
      const { data: gating } = await admin.from("app_config")
        .select("value").eq("key", "enforce_pro_gating").maybeSingle();
      const gatingOn = String(gating?.value ?? "").trim().toLowerCase() === "true";
      const freeCaller = isPro !== true && gatingOn;
      if (freeCaller) {
        const { data: cfg } = await admin.from("app_config")
          .select("value").eq("key", "free_daily_tasks").maybeSingle();
        const parsed = parseInt(String(cfg?.value ?? ""), 10);
        const allowance = Number.isFinite(parsed) && parsed >= 0 ? parsed : FREE_DAILY_TASKS_DEFAULT;
        const { count, error: countErr } = await admin.from("ai_check_usage")
          .select("*", { count: "exact", head: true })
          .eq("user_id", user.id).eq("verified", true)
          .gte("created_at", localDayStartIso(body.tzOffsetMin));
        if (countErr) return json({ error: "plan_check_failed" }, 503);
        if ((count ?? 0) >= allowance) return json({ error: "free_limit", limit: allowance }, 402);
      }

      // Credits: free pays the flat duration rate; Pro keeps the AI-valued
      // number set at creation (evaluate-task), clamped to the same caps.
      const flat = freeTierCredits(mins);
      const credits = freeCaller || !(Number(task.credits) > 0)
        ? flat.credits
        : capReward(Number(task.credits), mins);
      const xp = freeCaller || !(Number(task.xp) > 0)
        ? Math.max(5, Math.round(credits * 0.6 + 8))
        : Math.min(Number(task.xp), 200);

      const summary = String(body.summary ?? "").slice(0, 600) || null;
      const now = new Date().toISOString();

      // Claim the session first, conditionally, so two concurrent claims
      // cannot both pay.
      const { data: claimed } = await admin.from("mac_focus_sessions")
        .update({ claimed_at: now, reported_on_task_seconds: reported, on_task_seconds: onTask })
        .eq("id", sess.id).is("claimed_at", null).select("id");
      if (!claimed?.length) return json({ error: "already_claimed" }, 409);

      const { error: stampErr } = await admin.from("tasks").update({
        verified_at: now,
        proof_kind: "activity",
        proof_summary: summary,
        verify_attempts: (Number(task.verify_attempts) || 0) + 1,
      }).eq("id", task.id).eq("user_id", user.id);
      if (stampErr) {
        console.error("mac-focus stamp failed:", stampErr.code || "unknown");
        return json({ error: "stamp_failed" }, 500);
      }
      await admin.from("ai_check_usage")
        .insert({ user_id: user.id, proof_kind: "activity", verified: true });

      return json({ verified: true, credits, xp, onTaskSeconds: onTask });
    }

    return json({ error: "unknown_action" }, 400);
  } catch (err) {
    console.error("mac-focus unhandled:", (err as Error)?.message || "unknown");
    return json({ error: "internal" }, 500);
  }
});

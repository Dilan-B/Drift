// Drift – pacts: two friends keep their apps locked until both prove a task.
//
// POST { action: "start", friend } | { action: "answer", id, yes } | { action: "leave", id }
//   Runs the matching function in schema_v31_friends.sql AS the caller, which
//   holds every rule, then tells the other person with a push.
// POST { action: "done" }
//   The app calls this after a proof. The database already knows who is done
//   (tasks.verified_at); this only sends the push, once per person per pact.
//
// A push that fails is not an error: the app also listens for changes.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { pushText } from "../_shared/push_i18n.ts";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const REASONS = ["not_friends", "busy", "limit", "gone"];
type Pact = {
  id: string; starter_id: string; friend_id: string; joined_at: string | null;
  starter_done_at: string | null; friend_done_at: string | null; outcome: string | null;
};

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

// deno-lint-ignore no-explicit-any
async function tell(admin: any, to: string, from: string, title: string, body: string) {
  try {
    const [{ data: me }, { data: phones }] = await Promise.all([
      admin.from("profiles").select("username").eq("id", from).maybeSingle(),
      admin.from("push_tokens").select("expo_push_token, locale").eq("user_id", to),
    ]);
    if (!phones?.length) return;
    const who = { username: me?.username || "Drift" };
    const r = await fetch("https://exp.host/--/api/v2/push/send", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify(phones.map((p: { expo_push_token: string; locale: string | null }) => ({
        to: p.expo_push_token, sound: "default",
        title: pushText(p.locale || "en", title, who), body: pushText(p.locale || "en", body, who),
      }))),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) console.error(`pacts: push HTTP ${r.status}`);
  } catch (e) { console.error(`pacts: push ${(e as Error)?.name}`); }
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const auth = req.headers.get("Authorization");
    if (!auth) return json({ error: "Unauthorized" }, 401);
    const mine = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } } });
    const { data: { user } } = await mine.auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);
    if (!user.email_confirmed_at) return json({ error: "email_not_verified" }, 403);
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const body = await req.json().catch(() => ({}));

    if (body.action === "done") {
      for (const side of ["starter", "friend"]) {
        const { data } = await admin.from("pacts").update({ [`${side}_told_at`]: new Date().toISOString() })
          .eq(`${side}_id`, user.id).is(`${side}_told_at`, null).not(`${side}_done_at`, "is", null)
          .gte("created_at", new Date(Date.now() - 6 * 3_600_000).toISOString()).select("*");
        for (const p of (data || []) as Pact[]) {
          const other = side === "starter" ? p.friend_id : p.starter_id;
          if (p.outcome === "done") await tell(admin, other, user.id, "You both did it", "Open Drift to unlock your apps.");
          else if (!p.outcome && p.joined_at) await tell(admin, other, user.id, "{{username}} finished", "Your turn: finish a task");
        }
      }
      return json({ ok: true });
    }

    const id = String(body.action === "start" ? body.friend : body.id);
    if (!UUID.test(id)) return json({ error: "bad_request" }, 400);
    const call = {
      start: () => mine.rpc("start_pact", { p_friend: id }),
      answer: () => mine.rpc("answer_pact", { p_id: id, p_yes: body.yes === true }),
      leave: () => mine.rpc("leave_pact", { p_id: id }),
    }[body.action as string];
    if (!call) return json({ error: "bad_request" }, 400);
    const { data, error } = await call();
    // Reasons come back as 200s: supabase-js hides the body of anything else.
    if (error) return json({ ok: false, reason: REASONS.includes(error.message) ? error.message : "failed" });
    const pact = data as Pact;
    const other = pact.starter_id === user.id ? pact.friend_id : pact.starter_id;
    if (body.action === "start") await tell(admin, other, user.id, "{{username}} wants a pact", "Your apps stay locked until you both finish a task, or for 4 hours.");
    else if (body.action === "leave") { if (pact.joined_at) await tell(admin, other, user.id, "{{username}} left the pact.", "Open Drift to unlock your apps."); }
    else if (pact.joined_at) await tell(admin, other, user.id, "{{username}} is in", "Your apps stay locked until you both finish a task, or for 4 hours.");
    else await tell(admin, other, user.id, "{{username}} can't right now.", "Open Drift to unlock your apps.");
    return json({ ok: true, pact });
  } catch (e) {
    console.error("pacts:", (e as Error)?.name || "error");
    return json({ error: "Internal error" }, 500);
  }
});

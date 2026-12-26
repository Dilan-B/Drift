// Drift – health monitor.
//
// Why this exists: on 2026-10-23 OpenAI shut down gpt-4.1-nano and every task
// verification failed for 17 days before anyone noticed (users just saw
// "Couldn't read that image"). This function is the thing that notices.
//
// Called hourly by pg_cron (schema_v24_health_monitor.sql), never by the app.
// Each run:
//   1. User-facing failures: reads ai_check_usage for verify-task rows that
//      reached the AI step and got no verdict (= the user saw an AI error).
//   2. Canary (every 6h): one tiny real request to each configured OpenAI
//      model through the same chatBody() the app uses, so a retired model OR a
//      request-shape change fails here before it fails for a user — even when
//      nobody is using the app.
//   3. Deprecation watch (daily): reads OpenAI's deprecations page and warns
//      when a model we use is listed as being shut down (nano was announced
//      six months ahead).
//   4. Weekly heartbeat (Mondays): a summary email, so silence never has to
//      be read as "fine" — if it stops arriving, the monitor itself is broken.
//
// Alerts go to ALERT_EMAIL via Resend. Each alert re-sends at most every 6h
// while it keeps firing, and sends one "resolved" email when it clears.
//
// Cost: ~720 invocations/month (free tier is 500k), Resend free tier, and the
// canary is ~4 tiny OpenAI calls a day — about one cent a month.
//
// Auth: deployed with --no-verify-jwt because pg_cron sends no user JWT. The
// caller must send x-health-secret, which is generated inside Vault and never
// leaves the database except to this function.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { DEFAULT_MODEL, MODERATION_MODEL, chatBody } from "../_shared/openai.ts";

const MODEL_VISION = Deno.env.get("OPENAI_MODEL") || DEFAULT_MODEL;
const MODEL_TEXT = Deno.env.get("OPENAI_MODEL_TEXT") || MODEL_VISION;
// Models used outside verify/evaluate that the deprecation watch should also
// cover: the one that screens posts.
const EXTRA_WATCH: string[] = [MODERATION_MODEL];
const ALERT_EMAIL = Deno.env.get("ALERT_EMAIL") || "driftappcontact@gmail.com";
const FROM_EMAIL = "Drift Monitor <alerts@getdriftapp.org>";

const HOUR = 3_600_000;
const RESEND_EVERY_MS = 6 * HOUR;
const CANARY_EVERY_MS = 6 * HOUR - 10 * 60_000;   // slack for cron jitter
const DEPRECATION_EVERY_MS = 24 * HOUR - 10 * 60_000;
const HEARTBEAT_EVERY_MS = 6 * 24 * HOUR;
const HEARTBEAT_UTC_DAY = 1;   // Monday
const HEARTBEAT_UTC_HOUR = 13; // ~9am Eastern

// User-facing failure thresholds over the last 3 hours. The app is low
// volume, so a pure percentage would page on one timeout; requiring at least
// two errors AND errors outnumbering successes is quiet on a blip and loud on
// an outage (the nano outage was 6 errors, 0 successes).
const FAIL_WINDOW_H = 3;
const FAIL_MIN_ERRORS = 2;

// 32x32 solid green PNG — the smallest image that exercises the vision path.
const CANARY_PNG =
  "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR4nGMwWJBAU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULAPwUwD1l8Z1pAAAAAElFTkSuQmCC";

type Finding = { key: string; severity: "critical" | "warning"; title: string; detail: string };
type State = { key: string; firing: boolean; last_sent_at: string | null; last_run_at: string | null; note: string | null };

const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { "Content-Type": "application/json" } });

function timingSafeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // ── Auth ──────────────────────────────────────────────────
  const { data: expected, error: secretErr } = await supabase.rpc("health_check_secret");
  const given = req.headers.get("x-health-secret") || "";
  if (secretErr || !expected || !timingSafeEqual(given, String(expected))) {
    return json({ error: "unauthorized" }, 401);
  }

  let body: { test?: boolean; force?: boolean } = {};
  try { body = await req.json(); } catch { /* cron sends {} */ }

  // ── State ─────────────────────────────────────────────────
  const { data: rows } = await supabase.from("ops_alert_state").select("*");
  const state = new Map<string, State>((rows || []).map((r: State) => [r.key, r]));
  const now = Date.now();
  const since = (key: string, field: "last_sent_at" | "last_run_at") => {
    const v = state.get(key)?.[field];
    return v ? now - Date.parse(v) : Infinity;
  };
  const nowIso = new Date(now).toISOString();
  // Every change goes through here and is written in one upsert at the end.
  const dirty = new Set<string>();
  const patch = (key: string, p: Partial<State>) => {
    const cur = state.get(key) || { key, firing: false, last_sent_at: null, last_run_at: null, note: null };
    state.set(key, { ...cur, ...p });
    dirty.add(key);
  };

  const findings: Finding[] = [];
  const checked = new Set<string>(); // alert keys evaluated this run (others keep their state)

  // ── 1. User-facing failures ──────────────────────────────
  const { data: stats, error: statsErr } = await supabase.rpc("health_stats", { p_hours: FAIL_WINDOW_H });
  checked.add("verify_errors");
  if (statsErr) {
    findings.push({
      key: "stats_query", severity: "warning",
      title: "Health monitor could not read ai_check_usage",
      detail: `health_stats() failed (${statsErr.code || "unknown"}). User-facing failures are not being watched.`,
    });
    checked.add("stats_query");
  } else {
    checked.add("stats_query");
    const errs = Number(stats.ai_errors) || 0;
    const ok = (Number(stats.passed) || 0) + (Number(stats.rejected) || 0);
    if (errs >= FAIL_MIN_ERRORS && errs >= ok) {
      findings.push({
        key: "verify_errors", severity: "critical",
        title: `Task verification is failing for users (${errs} errors, ${ok} verdicts in ${FAIL_WINDOW_H}h)`,
        detail:
          `In the last ${FAIL_WINDOW_H} hours, ${errs} verification attempts reached the AI step and got no ` +
          `verdict, against ${ok} that did. Users are seeing "Couldn't read that image" or "The AI service ` +
          `didn't respond". Check verify-task logs for "OpenAI error" lines.`,
      });
    }
  }

  // ── 1b. Reported posts ───────────────────────────────────
  // Apple (1.2) expects us to act within 24 hours. No names or content here.
  const { count: reports, error: reportsErr } = await supabase
    .from("post_reports").select("id", { count: "exact", head: true }).is("handled_at", null);
  if (!reportsErr) {
    checked.add("reports");
    if (reports) {
      findings.push({
        key: "reports", severity: "critical",
        title: `${reports} reported post${reports > 1 ? "s" : ""} to review within 24 hours`,
        detail:
          `See them in the SQL editor:\n  select id, post_id, created_at from post_reports where handled_at is null;\n` +
          `The files are in Storage, bucket "posts", named by post id. Then take it down (true) or put it back (false):\n` +
          `  select moderate_report('<report id>', true);`,
      });
    }
  }

  const { count: words, error: wordsErr } = await supabase
    .from("comment_reports").select("id", { count: "exact", head: true }).is("handled_at", null);
  if (!wordsErr) {
    checked.add("comment_reports");
    if (words) {
      findings.push({
        key: "comment_reports", severity: "critical",
        title: `${words} reported comment${words > 1 ? "s" : ""} to review within 24 hours`,
        detail:
          `See them in the SQL editor:\n  select r.id, c.body from comment_reports r join post_comments c on c.id = r.comment_id where r.handled_at is null;\n` +
          `Then take it down (true) or put it back (false):\n` +
          `  select moderate_comment('<report id>', true);`,
      });
    }
  }

  // ── 2. Canary ─────────────────────────────────────────────
  const openaiKey = Deno.env.get("OPENAI_API_KEY");
  if (body.force || since("canary", "last_run_at") >= CANARY_EVERY_MS) {
    checked.add("canary");
    const problems: string[] = [];
    if (!openaiKey) problems.push("OPENAI_API_KEY secret is not set");
    else {
      const probes: Array<[string, string, unknown[]]> = [
        ["text", MODEL_TEXT, [{ role: "user", content: "Reply with the single word: ok" }]],
        ["vision", MODEL_VISION, [{
          role: "user",
          content: [
            { type: "text", text: "What colour is this image? One word." },
            { type: "image_url", image_url: { url: `data:image/png;base64,${CANARY_PNG}`, detail: "low" } },
          ],
        }]],
      ];
      for (const [kind, model, messages] of probes) {
        const res = await probe(openaiKey, model, messages);
        if (res) problems.push(`${kind} model ${model}: ${res}`);
      }
    }
    if (problems.length) {
      findings.push({
        key: "canary", severity: "critical",
        title: "OpenAI canary failed — AI task checks will fail for every user",
        detail:
          `A test request through the same code path the app uses did not work:\n- ${problems.join("\n- ")}\n\n` +
          `If the model is retired, set a new one: supabase secrets set OPENAI_MODEL=<model> ` +
          `(must accept images), or change DEFAULT_MODEL in supabase/functions/_shared/openai.ts and redeploy ` +
          `verify-task, evaluate-task and health-check.`,
      });
    }
    patch("canary", { last_run_at: nowIso });
  }

  // ── 3. Deprecation watch ─────────────────────────────────
  if (body.force || since("deprecation", "last_run_at") >= DEPRECATION_EVERY_MS) {
    const models = [...new Set([MODEL_VISION, MODEL_TEXT, ...EXTRA_WATCH])];
    const listed = await deprecationsMentioning(models);
    // null = page unreachable/unparseable: keep the previous state, don't alert on a flaky fetch.
    if (listed !== null) {
      checked.add("deprecation");
      if (listed.length) {
        findings.push({
          key: "deprecation", severity: "warning",
          title: `OpenAI lists ${listed.map(l => l.model).join(", ")} for shutdown`,
          detail:
            listed.map(l => `- ${l.model}: ${l.row}`).join("\n") +
            `\n\nSwitch before that date (see https://developers.openai.com/api/docs/deprecations). ` +
            `This check reads the page heuristically, so confirm there before acting.`,
        });
      }
    }
    patch("deprecation", { last_run_at: nowIso });
  }

  // ── Send / resolve ───────────────────────────────────────
  const sent: string[] = [];
  const firingKeys = new Set(findings.map(f => f.key));
  for (const f of findings) {
    const prev = state.get(f.key);
    // Deprecation warnings are slow-moving: once a week is plenty.
    const every = f.key === "deprecation" ? 7 * 24 * HOUR : RESEND_EVERY_MS;
    if (!prev?.firing || since(f.key, "last_sent_at") >= every) {
      const ok = await sendEmail(
        `${f.severity === "critical" ? "🔴" : "🟡"} Drift: ${f.title}`,
        `${f.detail}\n\nDetected ${new Date().toISOString()}. You'll get a reminder every ` +
          `${f.key === "deprecation" ? "week" : "6 hours"} while this continues, and an all-clear when it stops.`,
      );
      if (ok) { sent.push(f.key); patch(f.key, { firing: true, last_sent_at: nowIso, note: f.title }); }
      // If the email failed, stay not-firing so the next run tries again.
    }
  }
  for (const key of checked) {
    const prev = state.get(key);
    if (prev?.firing && !firingKeys.has(key)) {
      await sendEmail(`✅ Drift: resolved — ${prev.note || key}`,
        `This alert has cleared as of ${new Date().toISOString()}.\n\nWas: ${prev.note || key}`);
      patch(key, { firing: false });
      sent.push(`${key}:resolved`);
    }
  }

  // ── 4. Weekly heartbeat / manual test ────────────────────
  const d = new Date();
  const heartbeatDue = d.getUTCDay() === HEARTBEAT_UTC_DAY && d.getUTCHours() === HEARTBEAT_UTC_HOUR &&
    since("heartbeat", "last_sent_at") >= HEARTBEAT_EVERY_MS;
  if (body.test || heartbeatDue) {
    const { data: week } = await supabase.rpc("health_stats", { p_hours: 24 * 7 });
    const firing = [...state.values()].filter(s => s.firing).map(s => s.note || s.key);
    for (const f of findings) if (!firing.includes(f.title)) firing.push(f.title);
    const lines = [
      body.test ? "This is a test email from the Drift health monitor. Alerts will look like this." : "Weekly Drift health summary.",
      "",
      `Open alerts: ${firing.length ? "\n- " + firing.join("\n- ") : "none"}`,
      "",
      "Task verification, last 7 days:",
      week
        ? `- ${week.passed} passed, ${week.rejected} rejected, ${week.ai_errors} AI errors, ${week.gated} too early`
        : "- (stats unavailable)",
      week?.last_verdict_at ? `- last successful AI verdict: ${week.last_verdict_at}` : "- no AI verdicts recorded",
      "",
      `Models: vision ${MODEL_VISION}, text ${MODEL_TEXT}`,
      "",
      "If this email stops arriving on Mondays, the monitor itself has stopped: check the " +
        "drift_health_check cron job and the health-check function logs.",
    ];
    const ok = await sendEmail(body.test ? "Drift monitor: test email" : "Drift: weekly health summary", lines.join("\n"));
    if (ok && !body.test) patch("heartbeat", { last_sent_at: nowIso });
    if (ok) sent.push(body.test ? "test" : "heartbeat");
  }

  if (dirty.size) {
    const { error } = await supabase.from("ops_alert_state")
      .upsert([...dirty].map(k => ({ ...state.get(k)!, updated_at: nowIso })));
    if (error) console.error("health-check: state save failed", error.code || "unknown");
  }

  return json({ ok: true, findings: findings.map(f => f.key), sent });
});

/** Returns null when the model answered, else a short reason. */
async function probe(key: string, model: string, messages: unknown[]): Promise<string | null> {
  const controller = new AbortController();
  const t = setTimeout(() => controller.abort(), 20_000);
  try {
    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(chatBody(model, messages, { maxTokens: 16 })),
      signal: controller.signal,
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      return `HTTP ${r.status} ${e?.error?.code || e?.error?.type || ""}`.trim();
    }
    const d = await r.json();
    const text = String(d.choices?.[0]?.message?.content ?? "").trim();
    return text ? null : "empty reply (output budget spent on reasoning?)";
  } catch (e: any) {
    return e?.name === "AbortError" ? "timed out after 20s" : (e?.message || "request failed");
  } finally { clearTimeout(t); }
}

/**
 * Finds table rows on OpenAI's deprecations page where one of our models is
 * the thing being shut down. A row matches when the model appears in any cell
 * except the last one — the last column is the recommended replacement, which
 * is where a model we just migrated TO would show up.
 */
async function deprecationsMentioning(models: string[]): Promise<Array<{ model: string; row: string }> | null> {
  try {
    const r = await fetch("https://developers.openai.com/api/docs/deprecations", {
      headers: { "User-Agent": "drift-health-check" },
    });
    if (!r.ok) return null;
    const html = await r.text();
    const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [];
    if (!tables.length) return null;
    const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ").trim();
    const out: Array<{ model: string; row: string }> = [];
    // Only the cells that NAME the deprecated thing count. The page also lists
    // each model's recommended replacement, and matching that column is how
    // gpt-5.6-luna (the replacement for gpt-4.1-nano) got reported as being
    // shut down itself. Columns are told apart by their header text.
    const SKIP_HEADER = /replacement|recommended|date|status/i;
    for (const table of tables) {
      let skip = new Set<number>();
      for (const row of table.match(/<tr[\s\S]*?<\/tr>/gi) || []) {
        const raw = row.match(/<t[dh][\s\S]*?<\/t[dh]>/gi) || [];
        const cells = raw.map(strip);
        if (raw.length && raw.every(c => /^<th/i.test(c))) {
          skip = new Set(cells.flatMap((h, i) => SKIP_HEADER.test(h) ? [i] : []));
          continue;
        }
        if (cells.length < 2) continue;
        const deprecatedCells = cells.filter((_, i) => !skip.has(i)).join(" | ");
        for (const m of models) {
          const re = new RegExp(`(^|[^\\w.-])${m.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(-\\d{4}-\\d{2}-\\d{2})?($|[^\\w.-])`, "i");
          if (re.test(deprecatedCells) && !out.some(o => o.model === m)) {
            out.push({ model: m, row: cells.join(" | ").slice(0, 300) });
          }
        }
      }
    }
    return out;
  } catch { return null; }
}

async function sendEmail(subject: string, text: string): Promise<boolean> {
  const key = Deno.env.get("RESEND_API_KEY");
  if (!key) { console.error("health-check: RESEND_API_KEY not set"); return false; }
  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM_EMAIL, to: [ALERT_EMAIL], subject, text }),
    });
    if (!r.ok) console.error("health-check: resend failed", r.status);
    return r.ok;
  } catch (e: any) {
    console.error("health-check: resend error", e?.message || "unknown");
    return false;
  }
}

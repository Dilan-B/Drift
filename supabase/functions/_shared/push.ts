// A push to every phone someone has, each in its own language. Never throws: a
// push that fails must not undo what it was about.
import { pushText } from "./push_i18n.ts";

/** `title` and `body` are push_i18n keys; `said` replaces the body with someone's own words. */
// deno-lint-ignore no-explicit-any
export async function tell(admin: any, to: string, from: string, title: string, body: string, said?: string) {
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
        title: pushText(p.locale || "en", title, who), body: said ?? pushText(p.locale || "en", body, who),
      }))),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) console.error(`push HTTP ${r.status}`);
  } catch (e) { console.error(`push ${(e as Error)?.name}`); }
}

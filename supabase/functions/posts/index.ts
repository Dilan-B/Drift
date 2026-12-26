// Drift – post a timelapse to your friends, or take one down.
//
// POST { action: "publish", id, title, note?, minutes, has_clip, frames: base64 jpeg[] }
//   The app has already uploaded posts/<uid>/<id>.jpg (and .mp4). This checks
//   the files are there, screens the words and pictures, then writes the row
//   and tells their friends.
//   Until the row exists nobody else can read the files (schema_v31_friends.sql).
// POST { action: "delete", id }
//   Soft-deletes the row and removes the files.
// POST { action: "comment", id, post, body }
//   Screens the words, saves them, and tells the owner of the post.
// POST { action: "uncomment", id }
//   Takes a comment down: your own, or anyone's on your post.
//
// The only way a post or comment is ever created: clients can't write either.
//
// Screening is OpenAI's moderation endpoint (free). It can't watch video, so we
// send the uploaded still plus two stills the app took from the same session. A
// modified app could send honest stills with a different clip, which is what
// reporting is for. If screening can't run, nothing is posted.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { encode } from "https://deno.land/std@0.168.0/encoding/base64.ts";
import { MODERATION_MODEL } from "../_shared/openai.ts";
import { tell } from "../_shared/push.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const POSTS_A_DAY = 20;
const COMMENTS_A_DAY = 100;
const MAX_FRAMES = 2;
const FRAME_MAX_CHARS = 440_000;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
// Reasons come back as 200s: supabase-js hides the body of anything else.
const no = (reason: string) => { console.error(`posts: ${reason}`); return json({ ok: false, reason }); };
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** true = fine, false = not allowed, null = couldn't check. */
async function allowed(input: unknown): Promise<boolean | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 1500));
    try {
      const r = await fetch("https://api.openai.com/v1/moderations", {
        method: "POST",
        headers: { Authorization: `Bearer ${Deno.env.get("OPENAI_API_KEY")}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODERATION_MODEL, input }),
        signal: AbortSignal.timeout(15_000),
      });
      if (r.ok) {
        const flagged = (await r.json())?.results?.[0]?.flagged;
        if (typeof flagged === "boolean") return !flagged;
      }
      console.error(`posts: moderation HTTP ${r.status}`);
    } catch (e) { console.error(`posts: moderation ${(e as Error)?.name}`); }
  }
  return null;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  try {
    const auth = req.headers.get("Authorization");
    if (!auth) return json({ error: "Unauthorized" }, 401);
    const mine = createClient(
      Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!,
      { global: { headers: { Authorization: auth } } },
    );
    const { data: { user } } = await mine.auth.getUser();
    if (!user) return json({ error: "Unauthorized" }, 401);
    if (!user.email_confirmed_at) return json({ error: "email_not_verified" }, 403);

    const body = await req.json().catch(() => ({}));
    const id = String(body.id ?? "").toLowerCase();
    if (!UUID.test(id)) return json({ error: "bad_request" }, 400);

    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    const files = admin.storage.from("posts");
    const still = `${user.id}/${id}.jpg`, clip = `${user.id}/${id}.mp4`;

    if (body.action === "delete") {
      const { data, error } = await admin.from("posts").update({ deleted_at: new Date().toISOString() })
        .eq("id", id).eq("user_id", user.id).select("id");
      if (error) return no("save_failed");
      if (data?.length) {
        const { error: gone } = await files.remove([still, clip]);
        if (gone) console.error("posts: files not removed");
      }
      return json({ ok: true });
    }
    if (body.action === "uncomment") {
      const { data: it } = await admin.from("post_comments").select("user_id, posts(user_id)").eq("id", id).maybeSingle();
      const owner = (it?.posts as unknown as { user_id: string } | null)?.user_id;
      if (!it || (it.user_id !== user.id && owner !== user.id)) return no("gone");
      const { error } = await admin.from("post_comments").update({ deleted_at: new Date().toISOString() }).eq("id", id).is("deleted_at", null);
      return error ? no("save_failed") : json({ ok: true });
    }
    if (body.action === "comment") {
      const postId = String(body.post ?? "").toLowerCase(), said = text(body.body, 300);
      if (!UUID.test(postId) || !said) return json({ error: "bad_request" }, 400);
      // Read AS the caller: the posts policy decides who may comment.
      const { data: post } = await mine.from("posts").select("id, user_id").eq("id", postId).maybeSingle();
      if (!post) return no("gone");
      const { data: before } = await admin.from("post_comments").select("user_id").eq("id", id).maybeSingle();
      if (before) return before.user_id === user.id ? json({ ok: true, id }) : json({ error: "bad_request" }, 400);
      const { count } = await admin.from("post_comments").select("id", { count: "exact", head: true })
        .eq("user_id", user.id).gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
      if ((count ?? 0) >= COMMENTS_A_DAY) return no("limit");
      const fine = await allowed([{ type: "text", text: said }]);
      if (fine === false) return no("flagged");
      if (fine === null) return no("busy");
      const { error } = await admin.from("post_comments").insert({ id, post_id: postId, user_id: user.id, body: said });
      if (error) return no("save_failed");
      if (post.user_id !== user.id) await tell(admin, post.user_id, user.id, "{{username}} commented", "", said);
      return json({ ok: true, id });
    }
    if (body.action !== "publish") return json({ error: "bad_request" }, 400);

    const { data: profile } = await admin.from("profiles").select("account_type").eq("id", user.id).maybeSingle();
    if (profile?.account_type !== "personal") return json({ error: "not_allowed" }, 403);

    const { data: before } = await admin.from("posts").select("id, user_id").eq("id", id).maybeSingle();
    if (before) return before.user_id === user.id ? json({ ok: true, id }) : json({ error: "bad_request" }, 400);

    const reject = async (reason: string) => { await files.remove([still, clip]); return no(reason); };
    const { count } = await admin.from("posts").select("id", { count: "exact", head: true })
      .eq("user_id", user.id).gte("created_at", new Date(Date.now() - 86_400_000).toISOString());
    if ((count ?? 0) >= POSTS_A_DAY) return await reject("limit");

    const title = text(body.title, 200), note = text(body.note, 200);
    const minutes = Math.round(Number(body.minutes));
    const frames = (Array.isArray(body.frames) ? body.frames : [])
      .filter((f: unknown) => typeof f === "string" && f.length <= FRAME_MAX_CHARS && /^[A-Za-z0-9+/=]+$/.test(f)).slice(0, MAX_FRAMES);
    if (!title || !(minutes >= 1 && minutes <= 1440)) return await reject("bad_request");
    if (body.has_clip && frames.length < MAX_FRAMES) return await reject("bad_request");

    const { data: picture } = await files.download(still);
    if (!picture) return await reject("files");
    if (body.has_clip) {
      const { data: found } = await files.list(user.id, { search: `${id}.mp4`, limit: 1 });
      if (!found?.length) return await reject("files");
    }

    const image = (b64: string) => [{ type: "image_url", image_url: { url: `data:image/jpeg;base64,${b64}` } }];
    const verdicts = await Promise.all([
      allowed([{ type: "text", text: note ? `${title}\n${note}` : title }]),
      allowed(image(encode(await picture.arrayBuffer()))),
      ...frames.map((f: string) => allowed(image(f))),
    ]);
    if (verdicts.includes(false)) return await reject("flagged");
    if (verdicts.includes(null)) return await reject("busy");

    const { error } = await admin.from("posts").insert({ id, user_id: user.id, title, note: note || null, minutes, has_clip: !!body.has_clip });
    if (error) return await reject("save_failed");
    // Once a day per person: the first post is news, the fifth is noise.
    if (!count) {
      const { data: f } = await admin.from("friendships").select("user_id, friend_id").eq("status", "accepted")
        .or(`user_id.eq.${user.id},friend_id.eq.${user.id}`).limit(200);
      const friends = new Set((f ?? []).map((r) => (r.user_id === user.id ? r.friend_id : r.user_id)));
      const { data: grown } = await admin.from("profiles").select("id").in("id", [...friends]).eq("account_type", "personal");
      await Promise.all((grown ?? []).map((p) => tell(admin, p.id, user.id, "{{username}} posted a timelapse", "", title)));
    }
    return json({ ok: true, id });
  } catch (e) {
    console.error("posts:", (e as Error)?.name || "error");
    return json({ error: "Internal error" }, 500);
  }
});

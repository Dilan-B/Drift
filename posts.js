/**
 * posts.js
 * Timelapses posted to friends. Rules and storage: schema_v31_friends.sql; the
 * `posts` edge function screens and writes them.
 *
 * Clips are private, so they're downloaded with the session into the cache and
 * played from there. The cache only ever holds what the feed is showing.
 */
import { NativeModules } from "react-native";
import * as FS from "expo-file-system/legacy";
import * as ImageManipulator from "expo-image-manipulator";
import { randomUUID } from "expo-crypto";
import { SUPABASE_ANON, SUPABASE_URL, supabase } from "./supabase";
import { bundleFrames } from "./proofMedia";
import { markPosted } from "./recordings";

const cacheDir = () => `${FS.cacheDirectory}posts/`;
const plain = (uri) => decodeURI(uri.replace(/^file:\/\//, ""));
const changed = new Set(); // feeds to tell when a post is made

export const onPosted = (fn) => { changed.add(fn); return () => changed.delete(fn); };

async function headers() {
  const { data } = await supabase.auth.getSession();
  return { apikey: SUPABASE_ANON, Authorization: `Bearer ${data?.session?.access_token || ""}` };
}

/** Newest first, yours and your friends', with likes and comment counts. Throws if it can't be reached. */
export async function loadFeed(uid) {
  const { data, error } = await supabase.from("posts")
    .select("id, user_id, title, note, minutes, has_clip, created_at, profiles!posts_user_id_fkey(username, avatar_url), post_likes(user_id), post_comments(id)")
    .is("post_likes.removed_at", null)
    .order("created_at", { ascending: false }).limit(30);
  if (error) throw error;
  const keep = new Set(data.map((p) => p.id));
  FS.readDirectoryAsync(cacheDir()).then((names) => names.filter((n) => !keep.has(n.slice(0, 36)))
    .forEach((n) => FS.deleteAsync(cacheDir() + n, { idempotent: true }))).catch(() => {});
  return data.map(({ post_likes: likes, post_comments: comments, ...p }) => ({
    ...p, likes: likes.length, liked: likes.some((l) => l.user_id === uid), comments: comments.length,
  }));
}

export async function likePost(uid, id, on) {
  const { error } = await supabase.from("post_likes")
    .upsert({ post_id: id, user_id: uid, removed_at: on ? null : new Date().toISOString() }, { onConflict: "post_id,user_id" });
  return !error;
}

/** Oldest first. Throws if it can't be reached. */
export async function loadComments(postId) {
  const { data, error } = await supabase.from("post_comments")
    .select("id, user_id, body, created_at, profiles!post_comments_user_id_fkey(username, avatar_url)")
    .eq("post_id", postId).order("created_at", { ascending: false }).limit(200);
  if (error) throw error;
  return data.reverse();
}

/** Resolves to null once it's up, or why not: "flagged" | "limit" | "gone" | "failed". */
export async function addComment(postId, body) {
  const { data } = await supabase.functions.invoke("posts", { body: { action: "comment", id: randomUUID(), post: postId, body } }).catch(() => ({}));
  if (data?.ok) return null;
  return ["flagged", "limit", "gone"].includes(data?.reason) ? data.reason : "failed";
}

export async function deleteComment(id) {
  const { data } = await supabase.functions.invoke("posts", { body: { action: "uncomment", id } }).catch(() => ({}));
  return !!data?.ok;
}

export async function reportComment(uid, id) {
  const { error } = await supabase.from("comment_reports").insert({ comment_id: id, reporter_id: uid });
  return !error || error.code === "23505";
}

const loading = new Map();
/** Local uri of a post's "jpg" or "mp4", or null. */
export function postFile(post, ext) {
  const to = `${cacheDir()}${post.id}.${ext}`;
  if (!loading.has(to)) {
    loading.set(to, (async () => {
      if ((await FS.getInfoAsync(to)).exists) return to;
      await FS.makeDirectoryAsync(cacheDir(), { intermediates: true });
      const part = `${to}.part`;
      const { status } = await FS.downloadAsync(
        `${SUPABASE_URL}/storage/v1/object/authenticated/posts/${post.user_id}/${post.id}.${ext}`, part, { headers: await headers() });
      if (status !== 200) { await FS.deleteAsync(part, { idempotent: true }); return null; }
      await FS.moveAsync({ from: part, to });
      return to;
    })().catch(() => null).finally(() => loading.delete(to)));
  }
  return loading.get(to);
}

export const clearPostCache = () => FS.deleteAsync(cacheDir(), { idempotent: true }).catch(() => {});

async function upload(uid, id, ext, from) {
  const { status } = await FS.uploadAsync(`${SUPABASE_URL}/storage/v1/object/posts/${uid}/${id}.${ext}`, from, {
    httpMethod: "POST", uploadType: FS.FileSystemUploadType.BINARY_CONTENT,
    headers: { ...(await headers()), "Content-Type": ext === "mp4" ? "video/mp4" : "image/jpeg" },
  });
  if (status !== 200) throw new Error("upload");
}

/** Resolves to null once posted, or why not: "flagged" | "limit" | "failed". */
export async function publish(uid, recording, { title, minutes, note }) {
  const id = randomUUID(), small = `${FS.cacheDirectory}${id}.mp4`;
  try {
    const still = await ImageManipulator.manipulateAsync(recording.thumb, [{ resize: { width: 720 } }], { compress: 0.7, format: ImageManipulator.SaveFormat.JPEG });
    const { samples } = recording;
    const { frames, error } = await bundleFrames([samples[0], samples[samples.length >> 1], samples[samples.length - 1]]);
    if (error) return "failed";
    await upload(uid, id, "jpg", still.uri);
    if (recording.clip) {
      // The phone keeps the sharp copy; friends get one a third of the size.
      const shrunk = await NativeModules.TimelapseModule?.shrink?.(plain(recording.clip), plain(small)).catch(() => false);
      await upload(uid, id, "mp4", shrunk ? small : recording.clip);
    }
    const { data } = await supabase.functions.invoke("posts", {
      body: { action: "publish", id, title, note, minutes: Math.max(1, Math.round(minutes)), has_clip: !!recording.clip, frames: [frames[0], frames[frames.length - 1]] },
    });
    if (!data?.ok) return data?.reason === "flagged" || data?.reason === "limit" ? data.reason : "failed";
    await markPosted(uid, recording.id);
    changed.forEach((fn) => fn());
    return null;
  } catch { return "failed"; } finally { FS.deleteAsync(small, { idempotent: true }).catch(() => {}); }
}

export async function deletePost(id) {
  const { data } = await supabase.functions.invoke("posts", { body: { action: "delete", id } });
  return !!data?.ok;
}

export async function reportPost(uid, id) {
  const { error } = await supabase.from("post_reports").insert({ post_id: id, reporter_id: uid });
  return !error || error.code === "23505";
}

export const blockUser = async (id) => !(await supabase.rpc("block_user", { p_other: id })).error;
export const unblockUser = async (id) => !(await supabase.rpc("unblock_user", { p_other: id })).error;
export async function listBlocked() {
  const { data } = await supabase.from("blocks").select("blocked_id, profiles!blocks_blocked_id_fkey(username)").is("removed_at", null);
  return (data || []).map((b) => ({ id: b.blocked_id, username: b.profiles?.username }));
}

/** Ask someone to be friends, including someone who was removed before. */
export async function requestFriend(uid, id) {
  const { error } = await supabase.from("friendships").insert({ user_id: uid, friend_id: id, status: "pending" });
  if (!error) return;
  if (error.code !== "23505") throw error;
  const again = await supabase.from("friendships").update({ status: "pending" })
    .eq("user_id", uid).eq("friend_id", id).in("status", ["removed", "declined"]);
  if (again.error) throw again.error;
}

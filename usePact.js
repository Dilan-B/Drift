/**
 * usePact.js
 * A pact: you and a friend keep your apps locked until you've both proven a
 * task. Rules: schema_v31_friends.sql; pushes: the `pacts` edge function.
 *
 * Like useDailyLoop, this only says whether apps must stay locked (`held`).
 * You're held from the moment YOU commit: starting one, or joining one. The
 * live pact is kept on the phone too, so being offline neither frees you nor
 * keeps you past the end.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";

const key = (uid) => `drift_pact_${uid}`;
const COLS = "*, starter:profiles!pacts_starter_id_fkey(username, avatar_url), friend:profiles!pacts_friend_id_fkey(username, avatar_url)";

const isLive = (p) => !!p && !p.closed_at && Date.parse(p.ends_at) > Date.now();
const holds = (p, uid) => isLive(p) && (p.starter_id === uid || !!p.joined_at);

/** The pact from this person's side. */
export function sides(p, uid) {
  const mine = p.starter_id === uid;
  return {
    id: p.id,
    invited: !mine && !p.joined_at,   // they asked, you haven't answered
    joined: !!p.joined_at,
    me: { ...(mine ? p.starter : p.friend), done: !!(mine ? p.starter_done_at : p.friend_done_at) },
    them: { id: mine ? p.friend_id : p.starter_id, ...(mine ? p.friend : p.starter), done: !!(mine ? p.friend_done_at : p.starter_done_at) },
  };
}

export function usePact({ userId, enabled }) {
  const [state, setState] = useState({ uid: null, pact: null, notice: null });
  const ref = useRef(state);
  const heldRef = useRef(false);

  const apply = useCallback((uid, patch) => {
    if (patch.pact !== undefined && uid) {
      if (patch.pact) AsyncStorage.setItem(key(uid), JSON.stringify(patch.pact)).catch(() => {});
      else AsyncStorage.removeItem(key(uid)).catch(() => {});
    }
    ref.current = { ...ref.current, uid, ...patch };
    heldRef.current = holds(ref.current.pact, uid);
    setState(ref.current);
  }, []);

  const load = useCallback(async (uid) => {
    const { data, error } = await supabase.from("pacts").select(COLS).order("created_at", { ascending: false }).limit(5);
    if (ref.current.uid !== uid) return;
    const was = ref.current.pact;
    if (error || !data) {
      if (was && !isLive(was)) apply(uid, { pact: null, notice: holds({ ...was, ends_at: "9999-01-01" }, uid) ? { kind: "expired", ...sides(was, uid) } : null });
      return;
    }
    const now = data.find(isLive) || null;
    // One you were held by has ended: say how, once.
    const over = was && was.id !== now?.id && (data.find((p) => p.id === was.id) || was);
    const held = over && (over.starter_id === uid || !!over.joined_at);
    apply(uid, { pact: now, ...(held ? { notice: { kind: over.outcome || "expired", ...sides(over, uid) } } : {}) });
  }, [apply]);

  useEffect(() => {
    if (!enabled || !userId) {
      ref.current = { uid: null, pact: null, notice: null };
      heldRef.current = false;
      setState(ref.current);
      return;
    }
    let on = true;
    AsyncStorage.getItem(key(userId)).then((v) => JSON.parse(v)).catch(() => null).then((saved) => {
      if (!on) return;
      apply(userId, { pact: saved?.id ? saved : null, notice: null });
      load(userId);
    });
    const again = () => { if (ref.current.uid === userId) { apply(userId, {}); load(userId); } };
    const ch = supabase.channel(`pacts:${userId}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "pacts" }, again).subscribe();
    const app = AppState.addEventListener("change", (s) => { if (s === "active") again(); });
    return () => { on = false; supabase.removeChannel(ch); app.remove(); };
  }, [userId, enabled, apply, load]);

  // Live updates can drop, and the end needs no message from anyone.
  const { pact } = state;
  useEffect(() => {
    if (!pact) return;
    const poll = setInterval(() => load(userId), 30_000);
    // At the end let go by this phone's clock; load() only finds out how it ended.
    const end = setTimeout(() => { apply(userId, {}); load(userId); }, Math.max(0, Date.parse(pact.ends_at) - Date.now()) + 500);
    return () => { clearInterval(poll); clearTimeout(end); };
  }, [pact?.id, pact?.ends_at, userId, apply, load]);

  /** Resolves to null, or why it didn't work: "busy" | "limit" | "gone" | "failed". */
  const send = useCallback(async (body) => {
    const { data } = await supabase.functions.invoke("pacts", { body }).catch(() => ({}));
    // Leaving is your own doing, so it needs no notice.
    if (data?.ok && body.action !== "start") {
      const p = ref.current.pact;
      if (p && (body.action === "leave" || body.yes === false)) apply(userId, { pact: null });
    }
    await load(userId).catch(() => {});
    return data?.ok ? null : data?.reason || "failed";
  }, [userId, apply, load]);

  const start = useCallback((friend) => send({ action: "start", friend }), [send]);
  const answer = useCallback((id, yes) => send({ action: "answer", id, yes }), [send]);
  const leave = useCallback((id) => send({ action: "leave", id }), [send]);
  const proven = useCallback(() => { if (ref.current.pact) send({ action: "done" }); }, [send]);
  const clearNotice = useCallback(() => apply(ref.current.uid, { notice: null }), [apply]);

  const ready = enabled && !!userId && state.uid === userId;
  return {
    ready, start, answer, leave, proven, clearNotice, heldRef,
    pact: ready && isLive(pact) ? sides(pact, userId) : null,
    notice: ready ? state.notice : null,
    held: ready && holds(pact, userId),
  };
}

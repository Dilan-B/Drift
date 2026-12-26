/**
 * useDailyLoop.js
 * State machine for the daily loop on a personal account: plan the day, start a
 * task, prove it, claim screen time. Rules: dayPlanRules.js. Storage: dayPlan.js.
 *
 * This hook decides WHETHER apps must stay locked (`locked`) and never touches
 * the shield or the balance itself. Drift.jsx owns both, and folds `locked`
 * into the same effect that handles blocked hours.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { setPlannedDay } from "./screenTime";
import {
  claimReward, dayFor, emptyDay, loadDay, loadSession, planDayKey, saveDay, saveSession, workedMinutes,
} from "./dayPlan";

const sessionLocks = (s) => s?.phase === "placing" || s?.phase === "running";

/** `held`: something else (a pact) also wants the apps locked right now. */
export function useDailyLoop({ userId, enabled, family = false, held = false }) {
  const [state, setState] = useState({ uid: null, day: emptyDay(planDayKey()), session: null });
  // The ref is the authority between renders: callers grant balance in the same
  // tick as a transition and must see the new lock state immediately.
  const ref = useRef(state);
  const lockedRef = useRef(false);
  const heldRef = useRef(held);
  heldRef.current = held;

  const ready = enabled && !!userId && state.uid === userId;
  const locked = ready && (held || !state.day.planned || sessionLocks(state.session));
  // A pact starts and ends on its own, not through apply().
  if (ready) lockedRef.current = !!ref.current.uid && (held || !ref.current.day.planned || sessionLocks(ref.current.session));

  const apply = useCallback((patch) => {
    const next = { ...ref.current, ...patch };
    ref.current = next;
    lockedRef.current = !!next.uid && (heldRef.current || !next.day.planned || sessionLocks(next.session));
    setState(next);
    if (!next.uid) return;
    if (patch.day) saveDay(next.uid, next.day);
    if ("session" in patch) saveSession(next.uid, next.session);
  }, []);

  /** Move a finished session's minutes to "waiting for proof". */
  const toProof = useCallback((session, minutes, day = ref.current.day) => ({
    session: null,
    day: { ...day, proofs: { ...day.proofs, [session.task.id]: { minutes, task: session.task } } },
  }), []);

  // ── Load, including a session that was running when the app was killed ──
  useEffect(() => {
    if (!enabled || !userId) {
      ref.current = { uid: null, day: emptyDay(planDayKey()), session: null };
      lockedRef.current = false;
      setState(ref.current);
      // No morning plan for a family account or a signed-out phone, so the
      // shield must not ask for one.
      if (!userId || family) setPlannedDay("");
      return;
    }
    let cancelled = false;
    (async () => {
      const [day, saved] = await Promise.all([loadDay(userId, planDayKey()), loadSession(userId)]);
      const next = { day, session: saved?.task?.id && saved.phase === "running" ? saved : null };
      if (cancelled) return;
      apply({ uid: userId, ...next });
      setPlannedDay(next.day.planned ? next.day.day : "none");
    })();
    return () => { cancelled = true; };
  }, [userId, enabled, family, apply]);

  // ── New plan day, while the app is open or on return to it ──
  useEffect(() => {
    if (!ready) return;
    const check = () => {
      const today = planDayKey();
      if (ref.current.uid && ref.current.day.day !== today) apply({ day: dayFor(ref.current.day, today) });
    };
    const id = setInterval(check, 30_000);
    const sub = AppState.addEventListener("change", (s) => { if (s === "active") check(); });
    return () => { clearInterval(id); sub.remove(); };
  }, [ready, apply]);

  const markPlanned = useCallback(() => {
    apply({ day: { ...ref.current.day, planned: true } });
    setPlannedDay(ref.current.day.day);
  }, [apply]);

  /** Filming has a moment of setting up first; the plain timer starts at once. */
  const begin = useCallback((task, mode) => {
    const now = Date.now();
    apply({ session: { task, mode, phase: mode === "away" ? "running" : "placing", openedAt: now, startedAt: now } });
  }, [apply]);

  const setPhase = useCallback((phase) => {
    const s = ref.current.session;
    if (s) apply({ session: { ...s, phase, startedAt: phase === "running" ? Date.now() : s.startedAt } });
  }, [apply]);

  const drop = useCallback(() => apply({ session: null }), [apply]);

  /** Work is over. `minutes` comes from a recording; otherwise the clock decides. */
  const finish = useCallback((minutes) => {
    const s = ref.current.session;
    if (!s) return null;
    apply(toProof(s, minutes ?? workedMinutes({
      startedAt: s.startedAt, endedAt: Date.now(), plannedMinutes: s.task.minutes,
    })));
    return s.task;
  }, [apply, toProof]);

  const forget = useCallback((taskId) => {
    const { [taskId]: gone, ...proofs } = ref.current.day.proofs;
    if (gone) apply({ day: { ...ref.current.day, proofs } });
    return gone;
  }, [apply]);

  /** Proof accepted: its minutes join the bank. */
  const proven = useCallback((taskId) => {
    const gone = forget(taskId);
    if (gone) apply({ day: { ...ref.current.day, bankMinutes: ref.current.day.bankMinutes + gone.minutes } });
  }, [apply, forget]);

  /** Spend the bank. Returns the new day record, or null if it can't cover it. */
  const claim = useCallback((minutes) => {
    const day = claimReward(ref.current.day, minutes);
    if (day) apply({ day });
    return day;
  }, [apply]);

  return {
    ready,
    day: state.day,
    session: ready ? state.session : null,
    needsPlan: ready && !state.day.planned,
    locked,
    lockedRef,
    markPlanned, begin, setPhase, drop, finish, forget, proven, claim,
  };
}

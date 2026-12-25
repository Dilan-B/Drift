/**
 * dayPlan.js
 * Where the daily loop's state lives on the device. The rules are in
 * dayPlanRules.js.
 *
 *   day      { day, planned, bankMinutes, earnedMinutes, proofs }
 *            proofs: { [taskId]: { minutes, task } }, sessions finished but not
 *            yet proven. Kept so closing the proof sheet, or the app, never
 *            costs someone work they already did.
 *   session  { task, mode, phase, openedAt, startedAt }, the task being
 *            worked on. openedAt is before Lockbox's placement, startedAt after.
 *            mode "lockbox" | "away"; phase "placing" | "running" | "lost".
 *            Stored apart from the day so it survives the 4am turnover.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { supabase } from "./supabase";
import { DAY_START_HOUR, dayFor } from "./dayPlanRules";

export * from "./dayPlanRules";

const dayKey = (uid) => `drift_day_plan_${uid}`;
const sessionKey = (uid) => `drift_task_session_${uid}`;

const readJson = async (key) => {
  try { return JSON.parse((await AsyncStorage.getItem(key)) || "null"); } catch { return null; }
};

export const PLAN_LEDGER_REASON = "morning_plan";

export async function loadDay(uid, day) {
  return dayFor(await readJson(dayKey(uid)), day);
}
export const saveDay = (uid, record) =>
  AsyncStorage.setItem(dayKey(uid), JSON.stringify(record)).catch(() => {});

export const loadSession = (uid) => readJson(sessionKey(uid));
export const saveSession = (uid, session) =>
  (session
    ? AsyncStorage.setItem(sessionKey(uid), JSON.stringify(session))
    : AsyncStorage.removeItem(sessionKey(uid))
  ).catch(() => {});

/**
 * Whether today's morning unlock was already granted to this account, on this
 * phone or another. Without it a reinstall would hand out a second 30 minutes.
 * Offline or on error the answer is "no": a wrong lockout is worse.
 */
export async function planGrantedOnServer(uid) {
  try {
    const start = new Date();
    if (start.getHours() < DAY_START_HOUR) start.setDate(start.getDate() - 1);
    start.setHours(DAY_START_HOUR, 0, 0, 0);
    const query = supabase
      .from("credit_ledger").select("id")
      .eq("user_id", uid).eq("reason", PLAN_LEDGER_REASON)
      .gte("created_at", start.toISOString()).limit(1);
    // The unlock button waits on this, so a dead connection gets 4 seconds.
    const { data, error } = await Promise.race([
      query, new Promise((r) => setTimeout(() => r({ error: "timeout" }), 4000)),
    ]);
    return !error && !!data?.length;
  } catch { return false; }
}

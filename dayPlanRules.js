/**
 * dayPlanRules.js
 * The numbers behind the daily loop, in one place and free of React Native
 * imports so `node --test tools/day-plan.test.mjs` can check them.
 *
 *   1. Each morning apps are locked until the day is planned.
 *   2. Planning (PLAN_MIN_TASKS tasks) unlocks PLAN_GRANT_MINUTES.
 *   3. A task is started, worked on with apps blocked, then proven.
 *   4. Proven minutes go into a bank. 30 banked minutes buy 15 of screen time,
 *      60 buy 30, so several short tasks add up instead of paying nothing.
 */

/** Tasks needed before the morning unlock. One junk task shouldn't open it. */
export const PLAN_MIN_TASKS = 2;
export const PLAN_GRANT_MINUTES = 30;

/**
 * The plan day turns over at 4am, not midnight, so being up late doesn't ask
 * for tomorrow's plan. MIRRORED in ShieldConfigurationExtension.swift and
 * ScreenTimeModule.swift (balanceDayStart).
 */
export const DAY_START_HOUR = 4;

/** Rewards on offer after a task, and the worked minutes each one costs. */
export const REWARDS = [
  { minutes: 15, costs: 30 },
  { minutes: 30, costs: 60 },
];

/** Share of a task's length that must pass before "I'm done" (the server's
 *  proof gate is the same half: requiredWaitMs in verify-task). */
export const MIN_SESSION_SHARE = 0.5;

const pad = (n) => String(n).padStart(2, "0");

/** Local YYYY-MM-DD of the plan day `now` belongs to. */
export function planDayKey(now = new Date()) {
  // Calendar fields rather than subtracting 4h of milliseconds, which lands on
  // the wrong day around a daylight-saving change.
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getHours() < DAY_START_HOUR ? 1 : 0));
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const emptyDay = (day) => ({ day, planned: false, bankMinutes: 0, earnedMinutes: 0, proofs: {} });

/** The stored record if it is for `day`, else a fresh one that keeps finished
 *  work still waiting for proof. Tolerates junk. */
export function dayFor(record, day) {
  const proofs = record?.proofs && typeof record.proofs === "object" ? record.proofs : {};
  if (!record || record.day !== day) return { ...emptyDay(day), proofs };
  return {
    day,
    planned: record.planned === true,
    bankMinutes: Math.max(0, Number(record.bankMinutes) || 0),
    earnedMinutes: Math.max(0, Number(record.earnedMinutes) || 0),
    proofs,
  };
}

/** Balance after the morning unlock. Tops up TO the grant rather than adding,
 *  so it can't stack on a new account's welcome minutes. */
export const balanceAfterPlan = (balanceSeconds) =>
  Math.max(Math.max(0, balanceSeconds || 0), PLAN_GRANT_MINUTES * 60);

/** Whole minutes a session counts for: real elapsed time, never more than the
 *  task's planned length (a timer left running overnight isn't work). */
export function workedMinutes({ startedAt, endedAt, plannedMinutes }) {
  const elapsed = Math.floor((endedAt - startedAt) / 60_000);
  return Math.max(0, Math.min(Number(plannedMinutes) || 0, elapsed || 0));
}

/** Milliseconds until "I'm done" is allowed. */
export function msUntilFinishable({ startedAt, plannedMinutes, now }) {
  const need = Math.max(60_000, (Number(plannedMinutes) || 0) * 60_000 * MIN_SESSION_SHARE);
  return Math.max(0, startedAt + need - now);
}

export const affordableRewards = (bankMinutes) => REWARDS.filter((r) => bankMinutes >= r.costs);

/** Worked minutes still missing for the cheapest reward (0 = can claim). */
export const minutesToNextReward = (bankMinutes) => Math.max(0, REWARDS[0].costs - bankMinutes);

/** The day after claiming `minutes`, or null if the bank can't cover it. */
export function claimReward(day, minutes) {
  const reward = affordableRewards(day.bankMinutes).find((r) => r.minutes === minutes);
  if (!reward) return null;
  return { ...day, bankMinutes: day.bankMinutes - reward.costs, earnedMinutes: day.earnedMinutes + minutes };
}

/** Titles to offer from the last planned day, minus what's already on today. */
export function repeatableTasks(history, todayTasks, today, limit = 6) {
  const dayOf = (t) => t.task_date || t.createdAt?.slice?.(0, 10) || "";
  const past = (history || []).filter((t) => t?.title && dayOf(t) && dayOf(t) < today);
  const last = past.reduce((m, t) => (dayOf(t) > m ? dayOf(t) : m), "");
  const seen = new Set((todayTasks || []).map((t) => t.title.trim().toLowerCase()));
  const out = [];
  for (const t of past) {
    const key = t.title.trim().toLowerCase();
    if (dayOf(t) !== last || seen.has(key)) continue;
    seen.add(key);
    out.push({ title: t.title, cat: t.cat || "life", minutes: t.minutes || 30 });
    if (out.length >= limit) break;
  }
  return out;
}

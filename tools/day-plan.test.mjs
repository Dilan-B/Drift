// node --test tools/day-plan.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as R from "../dayPlanRules.js";

const at = (h, m = 0, d = 10) => new Date(2027, 0, d, h, m);
const day = (patch) => ({ ...R.emptyDay("2027-01-10"), ...patch });

test("the plan day turns over at 4am", () => {
  assert.equal(R.planDayKey(at(3, 59)), "2027-01-09");
  assert.equal(R.planDayKey(at(4)), "2027-01-10");
  assert.equal(R.planDayKey(at(23, 59)), "2027-01-10");
  assert.equal(R.planDayKey(new Date(2027, 0, 1, 1)), "2026-12-31");
});

test("the plan day is right across daylight-saving changes", () => {
  assert.equal(R.planDayKey(new Date(2027, 2, 14, 4, 30)), "2027-03-14");
  assert.equal(R.planDayKey(new Date(2027, 10, 7, 4, 30)), "2027-11-07");
  assert.equal(R.planDayKey(new Date(2027, 10, 7, 3, 30)), "2027-11-06");
});

test("a new day starts unplanned, and bad records don't unlock", () => {
  const old = day({ planned: true, bankMinutes: 50 });
  assert.deepEqual(R.dayFor(old, "2027-01-11"), R.emptyDay("2027-01-11"));
  assert.equal(R.dayFor(old, "2027-01-10").bankMinutes, 50);
  const proofs = { a: { minutes: 20, task: { id: "a" } } };
  assert.deepEqual(R.dayFor({ ...old, proofs }, "2027-01-11"), { ...R.emptyDay("2027-01-11"), proofs });
  assert.equal(R.dayFor({ day: "2027-01-10", planned: "yes", bankMinutes: "x" }, "2027-01-10").planned, false);
  assert.equal(R.dayFor(null, "2027-01-10").planned, false);
});

test("the morning unlock tops up to 30 minutes and never stacks", () => {
  assert.equal(R.balanceAfterPlan(0), 1800);
  assert.equal(R.balanceAfterPlan(1800), 1800);
  assert.equal(R.balanceAfterPlan(4000), 4000);
  assert.equal(R.balanceAfterPlan(-5), 1800);
});

test("sessions count real minutes, capped at the planned length", () => {
  const s = (mins, planned) => R.workedMinutes({ startedAt: 0, endedAt: mins * 60_000, plannedMinutes: planned });
  assert.equal(s(20, 30), 20);
  assert.equal(s(600, 30), 30);
  assert.equal(s(-5, 30), 0);
});

test("finishing opens at half the planned length", () => {
  const f = (now, planned) => R.msUntilFinishable({ startedAt: 0, plannedMinutes: planned, now });
  assert.equal(f(0, 30), 15 * 60_000);
  assert.equal(f(15 * 60_000, 30), 0);
  assert.equal(f(0, 0), 60_000);
});

test("short sessions add up to a reward", () => {
  assert.deepEqual(R.affordableRewards(15).map(r => r.minutes), []);
  assert.equal(R.minutesToNextReward(15), 15);
  assert.deepEqual(R.affordableRewards(30).map(r => r.minutes), [15]);
  assert.deepEqual(R.affordableRewards(60).map(r => r.minutes), [15, 30]);
});

test("claiming spends the bank and can't overdraw", () => {
  const a = R.claimReward(day({ bankMinutes: 75 }), 30);
  assert.equal(a.bankMinutes, 15);
  assert.equal(a.earnedMinutes, 30);
  assert.equal(R.claimReward(a, 15), null);
  assert.equal(R.claimReward(day({ bankMinutes: 45 }), 30), null);
  assert.equal(R.claimReward(day({ bankMinutes: 500 }), 45), null);
});

test("same as last time copies only the last planned day, without duplicates", () => {
  const h = [
    { title: "Read book", task_date: "2027-01-08", minutes: 20 },
    { title: "Gym session", task_date: "2027-01-07", minutes: 60 },
    { title: "read BOOK", task_date: "2027-01-08", minutes: 20 },
    { title: "Math homework", task_date: "2027-01-08", minutes: 45, cat: "learning" },
    { title: "Today thing", task_date: "2027-01-10", minutes: 45 },
  ];
  assert.deepEqual(R.repeatableTasks(h, [], "2027-01-10").map(t => t.title), ["Read book", "Math homework"]);
  assert.deepEqual(R.repeatableTasks(h, [{ title: "Math Homework" }], "2027-01-10").map(t => t.title), ["Read book"]);
  assert.deepEqual(R.repeatableTasks([], [], "2027-01-10"), []);
});

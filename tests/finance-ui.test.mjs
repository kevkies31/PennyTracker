import test from "node:test";
import assert from "node:assert/strict";
import { getAllowanceUsage, getDailySpending, selectActiveAllowance, activationTime,
  allowanceTotal, currentTopUps, appendTopUp, payoutCountdown, parseLocalDate } from "../js/finance-ui.js";

test("allowance usage handles empty, exact, and exceeded budgets", () => {
  assert.deepEqual(getAllowanceUsage(2000, 720), { percent: 36, remaining: 1280, over: false });
  assert.deepEqual(getAllowanceUsage(0, 50), { percent: 0, remaining: -50, over: false });
  assert.deepEqual(getAllowanceUsage(500, 500), { percent: 100, remaining: 0, over: false });
  assert.deepEqual(getAllowanceUsage(500, 720), { percent: 100, remaining: -220, over: true });
});

test("daily totals use local dates and exclude records outside the displayed week", () => {
  const days = getDailySpending([
    { date: new Date(2026, 11, 7, 23, 59), amount: 120 },
    { date: new Date(2026, 11, 7, 8), amount: "30" },
    { date: new Date(2026, 11, 13, 23, 59), amount: 150 },
    { date: new Date(2026, 11, 6), amount: 999 },
    { date: new Date(2026, 11, 14), amount: 999 },
    { date: new Date(2026, 11, 8), amount: "invalid" },
    { date: null, amount: 100 }
  ], new Date(2026, 11, 7));
  assert.deepEqual(days.map(day => day.amount), [150, 0, 0, 0, 0, 0, 150]);
});

test("an empty chart has seven zero days across a year boundary", () => {
  const days = getDailySpending([], new Date(2026, 11, 28));
  assert.equal(days.length, 7);
  assert.equal(days[6].date.getFullYear(), 2027);
  assert.equal(days[6].date.getDate(), 3);
  assert.ok(days.every(day => day.amount === 0));
});

test("editing an older allowance preserves the active selection, including legacy records", () => {
  const older = { id: "old", amount: 100, createdAt: new Date(2026, 11, 1), updatedAt: new Date(2026, 11, 2) };
  const active = { id: "active", amount: 500, createdAt: new Date(2026, 11, 3), updatedAt: new Date(2026, 11, 4) };
  assert.equal(selectActiveAllowance([older, active]).id, "active");
  const edited = { ...older, activatedAt: activationTime(older), updatedAt: new Date(2026, 11, 8) };
  assert.equal(selectActiveAllowance([edited, active]).id, "active");
  assert.equal(selectActiveAllowance([{ ...edited, activatedAt: new Date(2026, 11, 9) }, active]).id, "old");
  assert.equal(selectActiveAllowance([]), null);
});

test("Firestore timestamps and Date values use the same activation order", () => {
  const older = { id: "old", activatedAt: { toMillis: () => 1000 } };
  const newer = { id: "new", activatedAt: new Date(2000) };
  assert.equal(selectActiveAllowance([older, newer]).id, "new");
});

test("multiple top-ups add to the starting amount without carrying into another week", () => {
  const now = new Date(2026, 11, 9);
  let plan = { amount: 500, period: "weekly", topUps: [] };
  plan.topUps = appendTopUp(plan, { id: "a", amount: 200, date: "2026-12-07" }, now);
  plan.topUps = appendTopUp(plan, { id: "b", amount: 50.25, date: "2026-12-09" }, now);
  assert.equal(allowanceTotal(plan, now), 750.25);
  assert.equal(plan.amount, 500);
  assert.equal(allowanceTotal(plan, new Date(2026, 11, 14)), 500);
  assert.equal(currentTopUps(plan, now).length, 2);
  assert.equal(allowanceTotal({ ...plan, topUps: plan.topUps.filter(item => item.id !== "a") }, now), 550.25);
});

test("daily allowances count only top-ups received today and sum cents accurately", () => {
  const plan = { amount: 0.1, period: "daily", topUps: [
    { id: "a", amount: 0.2, date: "2026-12-08" },
    { id: "b", amount: 200, date: "2026-12-07" },
    { id: "c", amount: 200, date: "2026-12-09" }
  ] };
  assert.equal(allowanceTotal(plan, new Date(2026, 11, 8)), 0.3);
});

test("top-ups reject invalid money, invalid dates, previous periods, and future receipts", () => {
  const now = new Date(2026, 11, 8), plan = { amount: 500, period: "weekly" };
  for (const amount of [0, -1, NaN, Infinity, 1.234, 1e20]) {
    assert.throws(() => appendTopUp(plan, { id: "a", amount, date: "2026-12-08" }, now));
  }
  for (const date of ["2026-12-06", "2026-12-09", "2026-02-30", "invalid"]) {
    assert.throws(() => appendTopUp(plan, { id: "a", amount: 100, date }, now));
  }
});

test("retrying a top-up ID does not duplicate its amount or mutate existing receipts", () => {
  const now = new Date(2026, 11, 8), receipt = { id: "same", amount: 100, date: "2026-12-08" };
  const plan = { period: "weekly", topUps: [receipt] };
  assert.equal(appendTopUp(plan, receipt, now).length, 1);
  const added = appendTopUp(plan, { ...receipt, id: "new" }, now);
  assert.equal(added.length, 2);
  assert.equal(plan.topUps.length, 1);
});

test("payout countdown handles today, overdue, invalid dates, and year boundaries", () => {
  const now = new Date(2026, 11, 8, 23, 59);
  assert.equal(payoutCountdown("2026-12-11", now), 3);
  assert.equal(payoutCountdown("2026-12-08", now), 0);
  assert.equal(payoutCountdown("2026-12-07", now), -1);
  assert.equal(payoutCountdown("2027-01-01", new Date(2026, 11, 31)), 1);
  assert.equal(payoutCountdown(""), null);
  assert.equal(parseLocalDate("2026-02-30"), null);
  assert.equal(parseLocalDate("2028-02-29").getDate(), 29);
});

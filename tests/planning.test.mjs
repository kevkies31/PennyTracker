import test from "node:test";
import assert from "node:assert/strict";
import { budgetSummary, reservedEssentials, addReserve, makeCloseout, moneyCents } from "../js/planning.js";
import { allowanceTotal } from "../js/finance-ui.js";

const now = new Date(2026, 11, 8, 14);
const plan = () => ({ amount: 1000, period: "weekly", createdAt: new Date(2026, 10, 1), reserves: [], closeouts: [] });

test("reserves reduce available money without becoming expenses", () => {
  const allowance = { ...plan(), reserves: [{ id: "printing", name: "Printing", amount: 300, date: "2026-12-09" }] };
  const result = budgetSummary(allowance, [{ amount: 200, date: "2026-12-08" }], now);
  assert.equal(result.spent, 200);
  assert.equal(result.remaining, 800);
  assert.equal(result.reserved, 300);
  assert.equal(result.available, 500);
  const paid = budgetSummary({ ...allowance, reserves: [] }, [{ amount: 200, date: "2026-12-08" }, { amount: 300, date: "2026-12-08" }], now);
  assert.equal(paid.available, 500);
});

test("school costs count only remaining selected days and unpaid amounts", () => {
  const allowance = { ...plan(), schoolPlan: { enabled: true, days: [1, 2, 3, 4, 5], fare: 50, lunch: 80 } };
  const expenses = [{ amount: 25, date: "2026-12-08", schoolCost: "fare" }, { amount: 100, date: "2026-12-08", schoolCost: "lunch" }, { amount: 999, date: "2026-12-07", schoolCost: "fare" }];
  const reserved = reservedEssentials(allowance, expenses, now);
  assert.equal(reserved.schoolDays, 4);
  assert.equal(reserved.school, 25 + 3 * 130);
  assert.equal(reservedEssentials({ ...allowance, schoolPlan: { ...allowance.schoolPlan, enabled: false } }, expenses, now).school, 0);
});

test("daily school plans and overdue manual essentials do not reserve another period", () => {
  const allowance = { ...plan(), period: "daily", reserves: [{ amount: 200, date: "2026-12-07" }], schoolPlan: { enabled: true, days: [2], fare: 50, lunch: 80 } };
  assert.equal(reservedEssentials(allowance, [], now).total, 130);
  assert.equal(reservedEssentials(allowance, [], new Date(2026, 11, 9)).total, 0);
});

test("reserves may exceed remaining funds and display a shortfall", () => {
  const allowance = { ...plan(), reserves: [{ amount: 1200, date: "2026-12-09" }] };
  assert.equal(budgetSummary(allowance, [], now).available, -200);
  assert.throws(() => addReserve(allowance, { name: "Invalid", amount: -1, date: "2026-12-08" }, now));
  assert.throws(() => addReserve(allowance, { name: "Future week", amount: 20, date: "2026-12-14" }, now));
});

test("closeout snapshots leftover money and carry increases only the destination period", () => {
  const allowance = { ...plan(), topUps: [{ id: "extra", date: "2026-12-03", amount: 200 }] };
  const entry = makeCloseout(allowance, [{ date: "2026-12-02", amount: 800 }], "2026-12-04", "carry", now);
  assert.equal(entry.total, 1200);
  assert.equal(entry.amount, 400);
  assert.equal(entry.targetStart, "2026-12-07");
  const closed = { ...allowance, closeouts: [entry] };
  assert.equal(allowanceTotal(closed, now), 1400);
  assert.equal(allowanceTotal(closed, new Date(2026, 11, 14)), 1000);
  assert.throws(() => makeCloseout(closed, [], "2026-12-04", "carry", now), /already/);
});

test("savings do not increase spendable money and overspending moves zero", () => {
  const allowance = plan();
  const savings = makeCloseout(allowance, [], "2026-12-01", "savings", now);
  assert.equal(allowanceTotal({ ...allowance, closeouts: [savings] }, now), 1000);
  const exceeded = makeCloseout(allowance, [{ amount: 1500, date: "2026-12-02" }], "2026-12-01", "carry", now);
  assert.equal(exceeded.amount, 0);
  assert.equal(exceeded.remaining, -500);
});

test("closeout rejects unfinished, pre-creation, and unpaid periods", () => {
  assert.throws(() => makeCloseout(plan(), [], "2026-12-08", "carry", now), /completed/);
  assert.throws(() => makeCloseout(plan(), [], "2026-10-01", "carry", now), /existed/);
  assert.throws(() => makeCloseout({ ...plan(), reserves: [{ amount: 100, date: "2026-12-02" }] }, [], "2026-12-02", "carry", now), /unpaid/);
});

test("money is validated and counted in cents", () => {
  assert.equal(moneyCents(0.29), 29);
  for (const value of [NaN, Infinity, -1, 1.234, 1e20]) assert.throws(() => moneyCents(value));
});

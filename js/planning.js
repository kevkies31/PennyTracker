import { allowancePeriodStart, allowanceTotal, dateInputValue, parseLocalDate } from "./finance-ui.js";

export function moneyCents(value) {
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || !Number.isSafeInteger(Math.round(amount * 100))
      || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) throw new Error("Use a positive amount with up to two decimal places.");
  return Math.round(amount * 100);
}

export function expenseDate(expense) {
  if (expense.date instanceof Date) return expense.date;
  const local = parseLocalDate(expense.date);
  if (local) return local;
  const value = expense.date || expense.createdAt;
  const date = value?.toDate?.() || (value ? new Date(value) : null);
  return date && Number.isFinite(date.getTime()) ? date : null;
}

export function periodBounds(period, reference = new Date()) {
  const start = allowancePeriodStart(period, reference);
  const end = new Date(start);
  if (period === "weekly") end.setDate(end.getDate() + 6);
  return { start, end };
}

export function periodSpending(expenses, period, reference = new Date()) {
  const { start, end } = periodBounds(period, reference);
  const first = dateInputValue(start), last = dateInputValue(end);
  return expenses.reduce((total, item) => {
    const date = expenseDate(item), amount = Number(item.amount);
    return date && dateInputValue(date) >= first && dateInputValue(date) <= last && Number.isFinite(amount) && amount > 0
      ? total + Math.round(amount * 100) : total;
  }, 0) / 100;
}

export function reservedEssentials(allowance, expenses, now = new Date()) {
  const { start, end } = periodBounds(allowance?.period || "weekly", now);
  const first = dateInputValue(start), last = dateInputValue(end), today = dateInputValue(now);
  const manual = (allowance?.reserves || []).filter(item => parseLocalDate(item.date) && item.date >= first && item.date <= last);
  let cents = manual.reduce((sum, item) => sum + Math.round(Number(item.amount || 0) * 100), 0);
  let school = 0, schoolDays = 0;
  const plan = allowance?.schoolPlan;
  if (plan?.enabled) {
    for (const date = new Date(now.getFullYear(), now.getMonth(), now.getDate()); date <= end; date.setDate(date.getDate() + 1)) {
      if (!plan.days.includes(date.getDay())) continue;
      schoolDays++;
      for (const kind of ["fare", "lunch"]) {
        const paid = expenses.filter(item => item.schoolCost === kind && dateInputValue(expenseDate(item) || new Date(0)) === dateInputValue(date))
          .reduce((sum, item) => sum + Math.round(Number(item.amount || 0) * 100), 0);
        school += Math.max(0, Math.round(Number(plan[kind] || 0) * 100) - paid);
      }
    }
  }
  return { manual: cents / 100, school: school / 100, total: (cents + school) / 100, schoolDays,
    overdue: manual.filter(item => item.date < today).length };
}

export function budgetSummary(allowance, expenses, now = new Date()) {
  const total = allowanceTotal(allowance, now);
  const spent = periodSpending(expenses, allowance?.period || "weekly", now);
  const reserve = reservedEssentials(allowance, expenses, now);
  return { total, spent, remaining: (Math.round(total * 100) - Math.round(spent * 100)) / 100,
    reserved: reserve.total, available: (Math.round(total * 100) - Math.round(spent * 100) - Math.round(reserve.total * 100)) / 100, reserve };
}

export function addReserve(allowance, reserve, now = new Date()) {
  if (!reserve.name.trim() || !parseLocalDate(reserve.date) || moneyCents(reserve.amount) <= 0) throw new Error("Enter a name, amount, and valid due date.");
  const { start, end } = periodBounds(allowance.period, now);
  if (reserve.date < dateInputValue(start) || reserve.date > dateInputValue(end)) throw new Error("Choose a due date in the current allowance period.");
  const items = allowance.reserves || [];
  if (items.length >= 100) throw new Error("Remove older reserves before adding more.");
  return [...items, reserve];
}

export function makeCloseout(allowance, expenses, value, action, now = new Date()) {
  moneyCents(allowance.amount);
  const date = parseLocalDate(value);
  if (!date || !["carry", "savings"].includes(action)) throw new Error("Choose a completed period and where its leftover money should go.");
  const { start, end } = periodBounds(allowance.period, date);
  const current = allowancePeriodStart(allowance.period, now);
  if (end >= current) throw new Error("Only completed periods can be closed.");
  const created = allowance.createdAt?.toDate?.() || (allowance.createdAt ? new Date(allowance.createdAt) : null);
  if (!created || dateInputValue(end) < dateInputValue(created)) throw new Error("Choose a period when this allowance already existed.");
  const id = `${allowance.period}:${dateInputValue(start)}`;
  if ((allowance.closeouts || []).some(item => item.id === id)) throw new Error("This period has already been closed.");
  if ((allowance.reserves || []).some(item => item.date >= dateInputValue(start) && item.date <= dateInputValue(end))) {
    throw new Error("Pay or release the unpaid reserves from this period before closing it.");
  }
  if ((allowance.closeouts || []).length >= 500) throw new Error("This allowance has 500 closeouts. Create a new allowance to continue.");
  const total = allowanceTotal(allowance, end), spent = periodSpending(expenses, allowance.period, end);
  const remaining = (Math.round(total * 100) - Math.round(spent * 100)) / 100;
  return { id, period: allowance.period, start: dateInputValue(start), end: dateInputValue(end),
    total, spent, remaining, amount: Math.max(0, remaining), action,
    targetStart: dateInputValue(current), closedAt: now.toISOString() };
}

export function renderBudgetSummary(allowance, expenses, formatMoney) {
  const summary = budgetSummary(allowance, expenses);
  for (const [id, value] of [["available-balance", summary.available], ["remaining-balance", summary.remaining], ["reserved-balance", summary.reserved]]) {
    const node = document.getElementById(id);
    node.textContent = formatMoney(value);
    node.classList.toggle("is-negative", value < 0);
  }
  document.getElementById("budget-period").textContent = allowance ? (allowance.period === "daily" ? "Today" : "This week") : "Not set";
  document.getElementById("budget-detail").textContent = allowance
    ? `${formatMoney(summary.total)} allowance · ${formatMoney(summary.spent)} spent`
    : "Set an allowance to start planning.";
  document.getElementById("reserve-detail").textContent = summary.reserved
    ? `${formatMoney(summary.reserve.manual)} essentials · ${formatMoney(summary.reserve.school)} school costs`
    : "No money set aside";
  return summary;
}

export function getAllowanceUsage(allowance, spent) {
  return {
    percent: allowance > 0 ? Math.min(100, Math.max(0, spent / allowance * 100)) : 0,
    remaining: allowance - spent,
    over: allowance > 0 && spent > allowance
  };
}

export function dateInputValue(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function parseLocalDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return dateInputValue(date) === value ? date : null;
}

export function activationTime(allowance) {
  return allowance.activatedAt || allowance.updatedAt || allowance.createdAt || null;
}

function timestamp(value) {
  if (value && typeof value.toMillis === "function") return value.toMillis();
  if (value && typeof value.toDate === "function") return value.toDate().getTime();
  const time = value ? new Date(value).getTime() : 0;
  return Number.isFinite(time) ? time : 0;
}

export function selectActiveAllowance(allowances) {
  return [...allowances].sort((a, b) => timestamp(activationTime(b)) - timestamp(activationTime(a))
    || timestamp(b.createdAt) - timestamp(a.createdAt) || String(a.id).localeCompare(String(b.id)))[0] || null;
}

export function allowancePeriodStart(period, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (period === "weekly") start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  return start;
}

export function currentTopUps(allowance, now = new Date()) {
  const start = dateInputValue(allowancePeriodStart(allowance?.period, now));
  const today = dateInputValue(now);
  return (Array.isArray(allowance?.topUps) ? allowance.topUps : []).filter(item =>
    parseLocalDate(item.date) && item.date >= start && item.date <= today
    && Number.isFinite(item.amount) && item.amount > 0);
}

export function allowanceTotal(allowance, now = new Date()) {
  const base = Number(allowance?.amount) || 0;
  const start = dateInputValue(allowancePeriodStart(allowance?.period, now));
  const carried = (allowance?.closeouts || []).filter(item => item.action === "carry" && item.period === allowance.period && item.targetStart === start)
    .reduce((sum, item) => sum + Math.round(item.amount * 100), 0);
  return (Math.round(base * 100) + currentTopUps(allowance, now)
    .reduce((sum, item) => sum + Math.round(item.amount * 100), 0) + carried) / 100;
}

export function appendTopUp(allowance, receipt, now = new Date()) {
  if (!Number.isFinite(receipt.amount) || receipt.amount <= 0
      || !Number.isSafeInteger(Math.round(receipt.amount * 100))
      || Math.abs(receipt.amount * 100 - Math.round(receipt.amount * 100)) > 0.000001) {
    throw new Error("Enter a positive amount with no more than two decimal places.");
  }
  if (!parseLocalDate(receipt.date) || receipt.date < dateInputValue(allowancePeriodStart(allowance.period, now))
      || receipt.date > dateInputValue(now)) {
    throw new Error("Choose a received date in the active period, up to today.");
  }
  const receipts = Array.isArray(allowance.topUps) ? allowance.topUps : [];
  if (receipts.some(item => item.id === receipt.id)) return receipts;
  // shortcut: receipts stay on the allowance document; use a collection if a plan needs over 500 entries.
  if (receipts.length >= 500) throw new Error("This allowance has 500 top-ups. Create a new allowance to continue.");
  return [...receipts, { ...receipt, amount: Math.round(receipt.amount * 100) / 100 }];
}

export function payoutCountdown(value, now = new Date()) {
  const date = parseLocalDate(value);
  if (!date) return null;
  const dayNumber = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
  return dayNumber(date) - dayNumber(now);
}

export function renderNextAllowance(container, allowance) {
  container.replaceChildren();
  const label = document.createElement("span");
  label.className = "next-allowance-label";
  label.textContent = "Next allowance";
  const detail = document.createElement("div");
  const days = payoutCountdown(allowance?.nextAllowanceDate);
  const title = document.createElement("p");
  title.className = "next-allowance-date";
  title.textContent = days === null ? "Date not set" : new Intl.DateTimeFormat("en-PH", {
    weekday: "short", month: "short", day: "numeric", year: "numeric"
  }).format(parseLocalDate(allowance.nextAllowanceDate));
  const caption = document.createElement("p");
  caption.className = "tracker-caption";
  caption.textContent = days === null ? "Add the date you expect to receive your next allowance."
    : days === 0 ? "Expected today" : days > 0 ? `In ${days} ${days === 1 ? "day" : "days"}`
      : `${-days} ${days === -1 ? "day" : "days"} past the expected date. Update when received.`;
  detail.append(title, caption);
  const link = document.createElement("a");
  link.href = allowance ? "allowance.html?edit=active#allowance-form" : "allowance.html#allowance-form";
  link.className = "link-view-all";
  link.textContent = days === null ? "Set date" : "Edit date";
  link.dataset.editPayout = "";
  container.append(label, detail, link);
}

export function getDailySpending(expenses, start) {
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(start);
    date.setDate(date.getDate() + index);
    date.setHours(0, 0, 0, 0);
    return { date, amount: 0 };
  });
  for (const expense of expenses) {
    const amount = Number(expense.amount);
    if (!(expense.date instanceof Date) || !Number.isFinite(amount) || amount <= 0) continue;
    const day = days.find(({ date }) => date.getFullYear() === expense.date.getFullYear()
      && date.getMonth() === expense.date.getMonth() && date.getDate() === expense.date.getDate());
    if (day) day.amount += amount;
  }
  return days;
}

export function renderAllowanceTracker(container, allowance, spent, period, formatMoney) {
  container.replaceChildren();
  if (allowance <= 0) {
    const link = document.createElement("a");
    link.href = "allowance.html#allowance-form";
    link.className = "link-view-all";
    link.textContent = "Set an allowance to start tracking";
    container.append(link);
    return;
  }
  const usage = getAllowanceUsage(allowance, spent);
  const now = new Date();
  const end = new Date(now);
  if (period === "weekly") end.setDate(now.getDate() + (7 - now.getDay()) % 7);
  const dateLabel = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric" }).format(end);
  const heading = document.createElement("div");
  heading.className = "tracker-heading";
  const spentLabel = document.createElement("span");
  spentLabel.textContent = `${formatMoney(spent)} spent of ${formatMoney(allowance)}`;
  const endLabel = document.createElement("span");
  endLabel.textContent = period === "daily" ? "Ends today" : `Ends ${dateLabel}`;
  heading.append(spentLabel, endLabel);
  const track = document.createElement("div");
  track.className = "progress-track allowance-progress";
  track.setAttribute("role", "progressbar");
  track.setAttribute("aria-label", "Allowance spent");
  track.setAttribute("aria-valuemin", "0");
  track.setAttribute("aria-valuemax", "100");
  track.setAttribute("aria-valuenow", String(usage.percent));
  track.setAttribute("aria-valuetext", spentLabel.textContent);
  const fill = document.createElement("div");
  fill.className = "progress-fill";
  fill.style.width = `${usage.percent}%`;
  if (usage.over) fill.style.backgroundColor = "var(--color-danger)";
  track.append(fill);
  const caption = document.createElement("p");
  caption.className = usage.over ? "tracker-caption is-negative" : "tracker-caption";
  caption.textContent = usage.over
    ? `${formatMoney(-usage.remaining)} over your allowance`
    : `${Math.round(usage.percent)}% used · ${formatMoney(usage.remaining)} left`;
  container.append(heading, track, caption);
}

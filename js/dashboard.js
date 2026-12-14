import { bootProtectedPage } from "./auth.js";
import { allowancesPath, expensesPath } from "./account-data.js";
import { renderBudgetSummary } from "./planning.js";
import { renderShortcuts } from "./shortcuts.js";
import { db, isFirebaseConfigured } from "./firebase-config.js";
import { getDailySpending, renderAllowanceTracker, allowanceTotal, selectActiveAllowance, renderNextAllowance } from "./finance-ui.js";
import {
  collection,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const STANDARD_CATEGORIES = [
  "Food",
  "Transportation",
  "Load",
  "School Supplies",
  "Entertainment",
  "Others"
];

const state = {
  allowance: null,
  expenses: [],
  allowancesLoaded: false,
  expensesLoaded: false,
  error: null
};

// DOM Elements
const currentDateEl = document.getElementById("current-date");
const statusBannerEl = document.getElementById("status-banner");




const spendingSubtitleEl = document.getElementById("spending-subtitle");
const spendingContentEl = document.getElementById("spending-overview-content");
const recentTransactionsEl = document.getElementById("recent-transactions-content");

// Sidebar Mobile Navigation
const sidebarEl = document.getElementById("sidebar");
const sidebarToggleEl = document.getElementById("sidebar-toggle");
const sidebarCloseEl = document.getElementById("sidebar-close");
const sidebarBackdropEl = document.getElementById("sidebar-backdrop");

function initSidebar() {
  if (!sidebarEl || !sidebarToggleEl || !sidebarCloseEl || !sidebarBackdropEl) {
    return;
  }

  function openSidebar() {
    sidebarEl.classList.add("is-open");
    sidebarBackdropEl.classList.add("is-visible");
    sidebarToggleEl.setAttribute("aria-expanded", "true");
  }

  function closeSidebar() {
    sidebarEl.classList.remove("is-open");
    sidebarBackdropEl.classList.remove("is-visible");
    sidebarToggleEl.setAttribute("aria-expanded", "false");
  }

  sidebarToggleEl.addEventListener("click", openSidebar);
  sidebarCloseEl.addEventListener("click", closeSidebar);
  sidebarBackdropEl.addEventListener("click", closeSidebar);

  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && sidebarEl.classList.contains("is-open")) {
      closeSidebar();
    }
  });
}

function renderCurrentDate() {
  if (!currentDateEl) return;

  const now = new Date();
  const formatted = new Intl.DateTimeFormat("en-PH", {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric"
  }).format(now);

  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");

  currentDateEl.textContent = formatted;
  currentDateEl.setAttribute("datetime", `${year}-${month}-${day}`);
}

/**
 * Formats a numeric value in Philippine Peso (₱).
 */
function formatPeso(value) {
  const numeric = Number(value);
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  const isNegative = safeValue < 0;
  const absoluteFormatted = Math.abs(safeValue).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });

  return isNegative ? `-₱${absoluteFormatted}` : `₱${absoluteFormatted}`;
}

/**
 * Parses a Firestore Timestamp, YYYY-MM-DD string, ISO string, or Date
 * into a local Date object. Returns null if invalid.
 */
function parseDateValue(value) {
  if (!value) return null;

  if (typeof value.toDate === "function") {
    const d = value.toDate();
    return Number.isNaN(d.getTime()) ? null : d;
  }

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (dateOnlyMatch) {
      const year = Number(dateOnlyMatch[1]);
      const month = Number(dateOnlyMatch[2]) - 1;
      const day = Number(dateOnlyMatch[3]);
      return new Date(year, month, day);
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (typeof value === "number") {
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  return null;
}

function formatDisplayDate(value) {
  const date = parseDateValue(value);
  if (!date) return "—";

  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(date);
}

function isSameLocalDay(dateA, dateB) {
  return (
    dateA.getFullYear() === dateB.getFullYear() &&
    dateA.getMonth() === dateB.getMonth() &&
    dateA.getDate() === dateB.getDate()
  );
}

/**
 * Returns start (Monday 00:00:00.000) and end (Sunday 23:59:59.999)
 * for the calendar week containing referenceDate.
 */
function getCurrentWeekBounds(referenceDate) {
  const dayOfWeek = referenceDate.getDay(); // 0 = Sunday, 1 = Monday, ...
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;

  const start = new Date(
    referenceDate.getFullYear(),
    referenceDate.getMonth(),
    referenceDate.getDate() + diffToMonday,
    0,
    0,
    0,
    0
  );

  const end = new Date(
    start.getFullYear(),
    start.getMonth(),
    start.getDate() + 6,
    23,
    59,
    59,
    999
  );

  return { start, end };
}

function normalizePeriod(period) {
  const normalized = String(period || "").trim().toLowerCase();
  if (normalized === "daily") return "daily";
  if (normalized === "weekly") return "weekly";
  return null;
}

function filterExpensesForPeriod(expenses, activePeriod) {
  const now = new Date();
  const effectivePeriod = activePeriod || "weekly";

  if (effectivePeriod === "daily") {
    return expenses.filter((expense) => {
      const expenseDate = parseDateValue(expense.date) || parseDateValue(expense.createdAt);
      return expenseDate ? isSameLocalDay(expenseDate, now) : false;
    });
  }

  const { start, end } = getCurrentWeekBounds(now);
  return expenses.filter((expense) => {
    const expenseDate = parseDateValue(expense.date) || parseDateValue(expense.createdAt);
    if (!expenseDate) return false;
    return expenseDate >= start && expenseDate <= end;
  });
}

function getTimestampMillis(value) {
  const parsed = parseDateValue(value);
  return parsed ? parsed.getTime() : 0;
}

function showBanner(message, type = "info") {
  if (!statusBannerEl) return;
  statusBannerEl.textContent = message;
  statusBannerEl.className = `status-banner is-${type}`;
  statusBannerEl.hidden = false;
}

function hideBanner() {
  if (!statusBannerEl) return;
  statusBannerEl.hidden = true;
  statusBannerEl.textContent = "";
}

const CATEGORY_COLORS = {
  Food: "#2563eb",
  Transportation: "#0f766e",
  Load: "#b45309",
  "School Supplies": "#4338ca",
  Entertainment: "#9333ea",
  Others: "#64748b"
};

function getCategoryColor(categoryName) {
  return CATEGORY_COLORS[categoryName] || "#0284c7";
}

function createEmptyState(title, description, iconType = "chart") {
  const wrapper = document.createElement("div");
  wrapper.className = "empty-state";

  const iconBox = document.createElement("div");
  iconBox.className = "empty-state-icon";
  iconBox.setAttribute("aria-hidden", "true");

  if (iconType === "receipt") {
    iconBox.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"></path>
        <path d="M14 8H8"></path>
        <path d="M16 12H8"></path>
        <path d="M13 16H8"></path>
      </svg>`;
  } else {
    iconBox.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="20" x2="18" y2="10"></line>
        <line x1="12" y1="20" x2="12" y2="4"></line>
        <line x1="6" y1="20" x2="6" y2="14"></line>
      </svg>`;
  }

  const heading = document.createElement("p");
  heading.className = "empty-state-title";
  heading.textContent = title;

  const text = document.createElement("p");
  text.className = "empty-state-text";
  text.textContent = description;

  wrapper.append(iconBox, heading, text);
  return wrapper;
}

function renderSummaryCards() {
  return renderBudgetSummary(state.allowance, state.expenses, formatPeso).spent;
}

function renderSpendingOverview(periodExpenses, totalExpenses, activePeriod) {
  spendingContentEl.innerHTML = "";

  if (activePeriod === "daily") {
    spendingSubtitleEl.textContent = "Category breakdown for today";
  } else if (activePeriod === "weekly") {
    spendingSubtitleEl.textContent = "Category breakdown for this week (Mon–Sun)";
  } else {
    spendingSubtitleEl.textContent = "Category breakdown for the current period";
  }

  if (periodExpenses.length === 0) {
    spendingContentEl.appendChild(
      createEmptyState(
        "No spending data yet",
        "Expenses recorded for the active allowance period will appear here by category.",
        "chart"
      )
    );
    return;
  }

  // Aggregate totals per category
  const totalsByCategory = new Map();
  for (const category of STANDARD_CATEGORIES) {
    totalsByCategory.set(category, 0);
  }

  const customCategories = [];

  for (const expense of periodExpenses) {
    const rawCategory = typeof expense.category === "string" ? expense.category.trim() : "";
    const categoryName = rawCategory || "Others";
    const amount = Number(expense.amount);
    const safeAmount = Number.isFinite(amount) ? amount : 0;

    if (!totalsByCategory.has(categoryName)) {
      totalsByCategory.set(categoryName, 0);
      customCategories.push(categoryName);
    }

    totalsByCategory.set(categoryName, totalsByCategory.get(categoryName) + safeAmount);
  }

  customCategories.sort((a, b) => a.localeCompare(b));
  const orderedCategories = [...STANDARD_CATEGORIES, ...customCategories];

  const listEl = document.createElement("div");
  listEl.className = "category-list";

  for (const categoryName of orderedCategories) {
    const amount = totalsByCategory.get(categoryName) || 0;
    if (amount <= 0) continue;
    const percentage = totalExpenses > 0 ? (amount / totalExpenses) * 100 : 0;
    const clampedWidth = Math.min(100, Math.max(0, percentage));
    const categoryColor = getCategoryColor(categoryName);

    const itemEl = document.createElement("div");
    itemEl.className = amount > 0 ? "category-item" : "category-item is-zero";

    const rowEl = document.createElement("div");
    rowEl.className = "category-row";

    const nameGroupEl = document.createElement("div");
    nameGroupEl.className = "category-name-group";

    const dotEl = document.createElement("span");
    dotEl.className = "category-dot";
    if (amount > 0) {
      dotEl.style.backgroundColor = categoryColor;
    }

    const nameEl = document.createElement("span");
    nameEl.className = "category-name";
    nameEl.textContent = categoryName;

    nameGroupEl.append(dotEl, nameEl);

    const statsEl = document.createElement("div");
    statsEl.className = "category-stats";

    const amountEl = document.createElement("span");
    amountEl.className = "category-amount";
    amountEl.textContent = formatPeso(amount);

    const percentEl = document.createElement("span");
    percentEl.className = "category-percent";
    percentEl.textContent = `${percentage.toFixed(1)}%`;

    statsEl.append(amountEl, percentEl);
    rowEl.append(nameGroupEl, statsEl);

    const trackEl = document.createElement("div");
    trackEl.className = "progress-track";
    trackEl.setAttribute("role", "progressbar");
    trackEl.setAttribute("aria-label", `${categoryName} spending percentage`);
    trackEl.setAttribute("aria-valuenow", percentage.toFixed(1));
    trackEl.setAttribute("aria-valuemin", "0");
    trackEl.setAttribute("aria-valuemax", "100");

    const fillEl = document.createElement("div");
    fillEl.className = "progress-fill";
    fillEl.style.width = `${clampedWidth}%`;
    if (amount > 0) {
      fillEl.style.backgroundColor = categoryColor;
    }

    trackEl.appendChild(fillEl);
    itemEl.append(rowEl, trackEl);
    listEl.appendChild(itemEl);
  }

  spendingContentEl.appendChild(listEl);
}

function renderRecentTransactions(allExpenses) {
  recentTransactionsEl.innerHTML = "";

  if (allExpenses.length === 0) {
    recentTransactionsEl.appendChild(
      createEmptyState(
        "No expenses recorded yet",
        "Add your first expense to see it here.",
        "receipt"
      )
    );
    return;
  }

  const sortedExpenses = [...allExpenses].sort((a, b) => {
    const dateDiff = getTimestampMillis(b.date) - getTimestampMillis(a.date);
    if (dateDiff !== 0) return dateDiff;
    return getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt);
  });

  const recentFive = sortedExpenses.slice(0, 5);

  const tableWrapper = document.createElement("div");
  tableWrapper.className = "transactions-table-wrapper";

  const table = document.createElement("table");
  table.className = "transactions-table";

  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const label of ["Expense", "Category", "Date", "Amount"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);

  const tbody = document.createElement("tbody");
  for (const expense of recentFive) {
    const row = document.createElement("tr");

    const nameCell = document.createElement("td");
    nameCell.className = "tx-name";
    nameCell.textContent = expense.name || "Untitled Expense";

    const categoryName = expense.category || "Others";
    const categoryCell = document.createElement("td");
    const categoryBadge = document.createElement("span");
    categoryBadge.className = "tx-category";

    const categoryDot = document.createElement("span");
    categoryDot.className = "tx-category-dot";
    categoryDot.style.backgroundColor = getCategoryColor(categoryName);

    const categoryText = document.createElement("span");
    categoryText.textContent = categoryName;

    categoryBadge.append(categoryDot, categoryText);
    categoryCell.appendChild(categoryBadge);

    const dateCell = document.createElement("td");
    dateCell.className = "tx-date";
    dateCell.textContent = formatDisplayDate(expense.date || expense.createdAt);

    const amountCell = document.createElement("td");
    amountCell.className = "tx-amount";
    amountCell.textContent = formatPeso(expense.amount);

    row.append(nameCell, categoryCell, dateCell, amountCell);
    tbody.appendChild(row);
  }

  table.append(thead, tbody);
  tableWrapper.appendChild(table);
  recentTransactionsEl.appendChild(tableWrapper);
}

function renderExpenseChart() {
  const content = document.getElementById("expense-chart");
  if (!state.expensesLoaded) {
    content.textContent = "Loading expenses…";
    return;
  }
  const now = new Date();
  const { start, end } = getCurrentWeekBounds(now);
  const days = getDailySpending(state.expenses.map(expense => ({
    date: parseDateValue(expense.date) || parseDateValue(expense.createdAt),
    amount: expense.amount
  })), start);
  const shortDate = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric" });
  document.getElementById("chart-period").textContent = `${shortDate.format(start)} – ${shortDate.format(end)} · PHP`;
  const maximum = Math.max(1, ...days.map(day => day.amount));
  content.replaceChildren();
  const chart = document.createElement("div");
  chart.className = "daily-chart";
  chart.setAttribute("role", "img");
  chart.setAttribute("aria-label", "Daily expenses this week: " + days.map(day =>
    `${shortDate.format(day.date)} ${formatPeso(day.amount)}`).join(", "));
  for (const day of days) {
    const column = document.createElement("div");
    column.className = "chart-day";
    const upcoming = day.date > now && day.amount === 0;
    const value = document.createElement("span");
    value.className = "chart-value";
    value.textContent = upcoming ? "—" : day.amount.toLocaleString("en-PH", {
      notation: day.amount >= 10000 ? "compact" : "standard",
      maximumFractionDigits: 2
    });
    column.title = `${shortDate.format(day.date)}: ${upcoming ? "Upcoming" : formatPeso(day.amount)}`;
    const slot = document.createElement("div");
    slot.className = "chart-bar-slot";
    const bar = document.createElement("div");
    bar.className = "chart-bar";
    bar.style.height = `${day.amount / maximum * 100}%`;
    if (isSameLocalDay(day.date, now)) column.classList.add("is-today");
    slot.append(bar);
    const label = document.createElement("span");
    label.className = "chart-day-label";
    label.textContent = new Intl.DateTimeFormat("en-PH", { weekday: "short" }).format(day.date);
    column.append(value, slot, label);
    chart.append(column);
  }
  const caption = document.createElement("p");
  caption.className = "chart-caption";
  caption.textContent = days.every(day => day.amount === 0)
    ? "No expenses this week. Your spending will appear here as you record it."
    : "Daily totals for this week. Hover a day for its amount.";
  content.append(chart, caption);
}

function renderDashboard() {
  if (state.error) {
    showBanner(state.error, "error");
  } else if (!isFirebaseConfigured) {
    showBanner(
      "Firebase is not configured yet. Update js/firebase-config.js with your Firebase project credentials to load live Firestore data.",
      "warning"
    );
  } else {
    hideBanner();
  }

  const allowanceAmount = allowanceTotal(state.allowance);
  const activePeriod = state.allowance ? normalizePeriod(state.allowance.period) : null;
  const periodExpenses = filterExpensesForPeriod(state.expenses, activePeriod);

  const totalExpenses = renderSummaryCards(allowanceAmount, activePeriod, periodExpenses);
  renderNextAllowance(document.getElementById("next-allowance"), state.allowance);
  renderShortcuts(document.getElementById("expense-shortcuts"), formatPeso, state.allowance?.schoolPlan);
  const tracker = document.getElementById("allowance-tracker");
  if (state.allowancesLoaded && state.expensesLoaded) {
    renderAllowanceTracker(tracker, allowanceAmount, totalExpenses, activePeriod, formatPeso);
  }
  renderExpenseChart();
  renderSpendingOverview(periodExpenses, totalExpenses, activePeriod);
  renderRecentTransactions(state.expenses);
}

function subscribeToFirestore(uid) {
  if (!isFirebaseConfigured || !db) {
    state.allowancesLoaded = true;
    state.expensesLoaded = true;
    renderDashboard();
    return () => {};
  }

  // Real-time listener for the signed-in account's allowances.
  const stopAllowances = onSnapshot(
    collection(db, ...allowancesPath(uid)),
    (snapshot) => {
      const allowances = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data()
      }));

      state.allowance = selectActiveAllowance(allowances);
      state.allowancesLoaded = true;
      state.error = null;
      renderDashboard();
    },
    (error) => {
      console.error("Error listening to allowance records:", error);
      state.allowancesLoaded = true;
      state.error = "Unable to load allowance data from Firestore. Check your Firebase rules and connection.";
      renderDashboard();
    }
  );

  // Real-time listener for the signed-in account's expenses.
  const stopExpenses = onSnapshot(
    collection(db, ...expensesPath(uid)),
    (snapshot) => {
      state.expenses = snapshot.docs.map((doc) => ({
        id: doc.id,
        ...doc.data()
      }));

      state.expensesLoaded = true;
      state.error = null;
      renderDashboard();
    },
    (error) => {
      console.error("Error listening to expense records:", error);
      state.expensesLoaded = true;
      state.error = "Unable to load expense records from Firestore. Check your Firebase rules and connection.";
      renderDashboard();
    }
  );

  return () => {
    stopAllowances();
    stopExpenses();
  };
}

function initDashboard(user) {
  Object.assign(state, {
    allowance: null,
    expenses: [],
    allowancesLoaded: false,
    expensesLoaded: false,
    error: null
  });
  initSidebar();
  renderCurrentDate();
  return subscribeToFirestore(user.uid);
}

bootProtectedPage(initDashboard);

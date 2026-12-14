import { bootProtectedPage } from "./auth.js";
import { expensePath, expensesPath } from "./account-data.js";
import { db, isFirebaseConfigured } from "./firebase-config.js";
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const STANDARD_CATEGORIES = [
  "Food",
  "Transportation",
  "Load",
  "School Supplies",
  "Entertainment",
  "Others"
];

const CATEGORY_COLORS = {
  Food: "#2563eb",
  Transportation: "#0f766e",
  Load: "#b45309",
  "School Supplies": "#4338ca",
  Entertainment: "#9333ea",
  Others: "#64748b"
};

const state = {
  uid: null,
  expenses: [],
  loaded: false,
  error: null,
  editingId: null,
  deletingId: null
};

// DOM Elements
const currentDateEl = document.getElementById("current-date");
const statusBannerEl = document.getElementById("status-banner");

const filterSearchEl = document.getElementById("filter-search");
const filterCategoryEl = document.getElementById("filter-category");
const filterPeriodEl = document.getElementById("filter-period");
const clearFiltersBtnEl = document.getElementById("clear-filters-btn");

const transactionsSummaryEl = document.getElementById("transactions-summary");
const transactionsContentEl = document.getElementById("transactions-content");

// Edit Modal Elements
const editModalEl = document.getElementById("edit-modal");
const editModalCloseEl = document.getElementById("edit-modal-close");
const editFormEl = document.getElementById("edit-expense-form");
const editErrorBannerEl = document.getElementById("edit-error-banner");
const editNameEl = document.getElementById("edit-name");
const editAmountEl = document.getElementById("edit-amount");
const editCategoryEl = document.getElementById("edit-category");
const editCustomGroupEl = document.getElementById("edit-custom-category-group");
const editCustomInputEl = document.getElementById("edit-custom-category");
const editDateEl = document.getElementById("edit-date");
const editNotesEl = document.getElementById("edit-notes");
const editSchoolCostEl = document.getElementById("edit-school-cost");
const editCancelBtnEl = document.getElementById("edit-cancel-btn");
const editSaveBtnEl = document.getElementById("edit-save-btn");

// Delete Modal Elements
const deleteModalEl = document.getElementById("delete-modal");
const deleteModalCloseEl = document.getElementById("delete-modal-close");
const deleteConfirmTextEl = document.getElementById("delete-confirm-text");
const deleteCancelBtnEl = document.getElementById("delete-cancel-btn");
const deleteConfirmBtnEl = document.getElementById("delete-confirm-btn");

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
    if (event.key === "Escape") {
      if (!editModalEl.hidden) {
        closeEditModal();
      } else if (!deleteModalEl.hidden) {
        closeDeleteModal();
      } else if (sidebarEl.classList.contains("is-open")) {
        closeSidebar();
      }
    }
  });
}

function getCategoryColor(categoryName) {
  return CATEGORY_COLORS[categoryName] || "#0284c7";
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
      return new Date(
        Number(dateOnlyMatch[1]),
        Number(dateOnlyMatch[2]) - 1,
        Number(dateOnlyMatch[3])
      );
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

function toInputDateString(value) {
  const date = parseDateValue(value);
  if (!date) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

function getTimestampMillis(value) {
  const parsed = parseDateValue(value);
  return parsed ? parsed.getTime() : 0;
}

function isSameLocalDay(dateA, dateB) {
  return (
    dateA.getFullYear() === dateB.getFullYear() &&
    dateA.getMonth() === dateB.getMonth() &&
    dateA.getDate() === dateB.getDate()
  );
}

function getCurrentWeekBounds(referenceDate) {
  const dayOfWeek = referenceDate.getDay();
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

function populateCategoryFilter() {
  const previousValue = filterCategoryEl.value;
  const customCategories = new Set();

  for (const expense of state.expenses) {
    const categoryName =
      typeof expense.category === "string" && expense.category.trim()
        ? expense.category.trim()
        : "Others";
    if (!STANDARD_CATEGORIES.includes(categoryName)) {
      customCategories.add(categoryName);
    }
  }

  const orderedCategories = [
    ...STANDARD_CATEGORIES,
    ...[...customCategories].sort((a, b) => a.localeCompare(b))
  ];

  filterCategoryEl.innerHTML = "";

  const allOption = document.createElement("option");
  allOption.value = "all";
  allOption.textContent = "All Categories";
  filterCategoryEl.appendChild(allOption);

  for (const categoryName of orderedCategories) {
    const option = document.createElement("option");
    option.value = categoryName;
    option.textContent = categoryName;
    filterCategoryEl.appendChild(option);
  }

  if (
    previousValue === "all" ||
    orderedCategories.includes(previousValue)
  ) {
    filterCategoryEl.value = previousValue;
  } else {
    filterCategoryEl.value = "all";
  }
}

function getFilteredExpenses() {
  const queryText = filterSearchEl.value.trim().toLowerCase();
  const selectedCategory = filterCategoryEl.value;
  const selectedPeriod = filterPeriodEl.value;
  const now = new Date();
  const weekBounds = getCurrentWeekBounds(now);

  const filtered = state.expenses.filter((expense) => {
    const name = String(expense.name || "").toLowerCase();
    const notes = String(expense.notes || "").toLowerCase();
    if (queryText && !name.includes(queryText) && !notes.includes(queryText)) {
      return false;
    }

    const categoryName =
      typeof expense.category === "string" && expense.category.trim()
        ? expense.category.trim()
        : "Others";
    if (selectedCategory !== "all" && categoryName !== selectedCategory) {
      return false;
    }

    if (selectedPeriod !== "all") {
      const expenseDate =
        parseDateValue(expense.date) || parseDateValue(expense.createdAt);
      if (!expenseDate) return false;

      if (selectedPeriod === "today" && !isSameLocalDay(expenseDate, now)) {
        return false;
      }

      if (
        selectedPeriod === "week" &&
        (expenseDate < weekBounds.start || expenseDate > weekBounds.end)
      ) {
        return false;
      }

      if (
        selectedPeriod === "month" &&
        (expenseDate.getFullYear() !== now.getFullYear() ||
          expenseDate.getMonth() !== now.getMonth())
      ) {
        return false;
      }
    }

    return true;
  });

  filtered.sort((a, b) => {
    const dateDiff = getTimestampMillis(b.date) - getTimestampMillis(a.date);
    if (dateDiff !== 0) return dateDiff;
    return getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt);
  });

  return filtered;
}

function createEmptyState(title, description, includeReset = false) {
  const wrapper = document.createElement("div");
  wrapper.className = "empty-state";

  const iconBox = document.createElement("div");
  iconBox.className = "empty-state-icon";
  iconBox.setAttribute("aria-hidden", "true");
  iconBox.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"></path>
      <path d="M14 8H8"></path>
      <path d="M16 12H8"></path>
      <path d="M13 16H8"></path>
    </svg>`;

  const heading = document.createElement("p");
  heading.className = "empty-state-title";
  heading.textContent = title;

  const text = document.createElement("p");
  text.className = "empty-state-text";
  text.textContent = description;

  wrapper.append(iconBox, heading, text);

  if (includeReset) {
    const resetBtn = document.createElement("button");
    resetBtn.type = "button";
    resetBtn.className = "btn btn-secondary btn-sm";
    resetBtn.textContent = "Reset Filters";
    resetBtn.addEventListener("click", resetFilters);
    wrapper.appendChild(resetBtn);
  }

  return wrapper;
}

function renderTransactions() {
  if (state.error) {
    showBanner(state.error, "error");
  } else if (!isFirebaseConfigured) {
    showBanner(
      "Firebase is not configured yet. Update js/firebase-config.js with your Firebase project credentials.",
      "warning"
    );
  }

  if (!state.loaded) {
    return;
  }

  const filtered = getFilteredExpenses();
  const totalAmount = filtered.reduce((sum, item) => {
    const amount = Number(item.amount);
    return sum + (Number.isFinite(amount) ? amount : 0);
  }, 0);

  const countLabel =
    filtered.length === 1 ? "1 expense" : `${filtered.length} expenses`;
  transactionsSummaryEl.textContent = `Showing ${countLabel} · Total: ${formatPeso(totalAmount)}`;

  transactionsContentEl.innerHTML = "";

  if (state.expenses.length === 0) {
    transactionsContentEl.appendChild(
      createEmptyState(
        "No expenses recorded yet",
        "Click Add Expense above to record your first expense."
      )
    );
    return;
  }

  if (filtered.length === 0) {
    transactionsContentEl.appendChild(
      createEmptyState(
        "No matching expenses",
        "Try adjusting your search or filter selections.",
        true
      )
    );
    return;
  }

  const tableWrapper = document.createElement("div");
  tableWrapper.className = "transactions-table-wrapper";

  const table = document.createElement("table");
  table.className = "transactions-table";

  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const label of ["Expense", "Category", "Date", "Amount", "Actions"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);

  const tbody = document.createElement("tbody");
  for (const expense of filtered) {
    const row = document.createElement("tr");

    const nameCell = document.createElement("td");
    nameCell.className = "tx-name";
    nameCell.textContent = expense.name || "Untitled Expense";
    if (typeof expense.notes === "string" && expense.notes.trim()) {
      const notesSpan = document.createElement("span");
      notesSpan.className = "tx-notes";
      notesSpan.textContent = expense.notes.trim();
      nameCell.appendChild(notesSpan);
    }

    const categoryName =
      typeof expense.category === "string" && expense.category.trim()
        ? expense.category.trim()
        : "Others";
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

    const actionsCell = document.createElement("td");
    const actionsGroup = document.createElement("div");
    actionsGroup.className = "tx-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-secondary btn-sm";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => openEditModal(expense));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-danger btn-sm";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", () => openDeleteModal(expense));

    actionsGroup.append(editBtn, deleteBtn);
    actionsCell.appendChild(actionsGroup);

    row.append(nameCell, categoryCell, dateCell, amountCell, actionsCell);
    tbody.appendChild(row);
  }

  table.append(thead, tbody);
  tableWrapper.appendChild(table);
  transactionsContentEl.appendChild(tableWrapper);
}

function resetFilters() {
  filterSearchEl.value = "";
  filterCategoryEl.value = "all";
  filterPeriodEl.value = "all";
  renderTransactions();
}

// ==========================================================================
// Edit Modal
// ==========================================================================

function toggleEditCustomCategory() {
  const isCustom = editCategoryEl.value === "__custom__";
  editCustomGroupEl.hidden = !isCustom;
  editCustomInputEl.required = isCustom;
  if (!isCustom) {
    editCustomInputEl.value = "";
  }
}

function openEditModal(expense) {
  state.editingId = expense.id;
  editErrorBannerEl.hidden = true;
  editErrorBannerEl.textContent = "";

  editNameEl.value = expense.name || "";
  editAmountEl.value = Number(expense.amount) || "";

  const categoryName =
    typeof expense.category === "string" && expense.category.trim()
      ? expense.category.trim()
      : "Others";

  if (STANDARD_CATEGORIES.includes(categoryName)) {
    editCategoryEl.value = categoryName;
    editCustomInputEl.value = "";
  } else {
    editCategoryEl.value = "__custom__";
    editCustomInputEl.value = categoryName;
  }
  toggleEditCustomCategory();

  editDateEl.value = toInputDateString(expense.date || expense.createdAt);
  editNotesEl.value = expense.notes || "";
  editSchoolCostEl.value = ["fare", "lunch"].includes(expense.schoolCost) ? expense.schoolCost : "";

  editModalEl.hidden = false;
  editNameEl.focus();
}

function closeEditModal() {
  state.editingId = null;
  editModalEl.hidden = true;
}

async function handleEditSubmit(event) {
  event.preventDefault();
  if (!state.editingId || !state.uid || !db) return;
  if (!state.expenses.some(expense => expense.id === state.editingId)) {
    editErrorBannerEl.textContent = "This expense is not part of your account.";
    editErrorBannerEl.hidden = false;
    return;
  }

  editErrorBannerEl.hidden = true;
  const name = editNameEl.value.trim();
  const amount = Number.parseFloat(editAmountEl.value);
  const category =
    editCategoryEl.value === "__custom__"
      ? editCustomInputEl.value.trim()
      : editCategoryEl.value.trim();
  const date = editDateEl.value.trim();
  const notes = editNotesEl.value.trim();

  if (!name) {
    editErrorBannerEl.textContent = "Please enter an expense name.";
    editErrorBannerEl.hidden = false;
    editNameEl.focus();
    return;
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    editErrorBannerEl.textContent = "Please enter a valid amount greater than ₱0.00.";
    editErrorBannerEl.hidden = false;
    editAmountEl.focus();
    return;
  }

  if (!category) {
    editErrorBannerEl.textContent = "Please enter a custom category name.";
    editErrorBannerEl.hidden = false;
    editCustomInputEl.focus();
    return;
  }

  if (!date) {
    editErrorBannerEl.textContent = "Please select a valid date.";
    editErrorBannerEl.hidden = false;
    editDateEl.focus();
    return;
  }

  editSaveBtnEl.disabled = true;
  editSaveBtnEl.textContent = "Saving...";

  try {
    await updateDoc(doc(db, ...expensePath(state.uid, state.editingId)), {
      name,
      amount,
      category,
      date,
      notes,
      schoolCost: editSchoolCostEl.value
    });
    closeEditModal();
    showBanner(`Updated "${name}" (${formatPeso(amount)}).`, "success");
  } catch (error) {
    console.error("Error updating expense:", error);
    editErrorBannerEl.textContent =
      error && error.code === "permission-denied"
        ? "Permission denied by Firestore rules. Allow write access to update expenses."
        : "Unable to update expense. Please try again.";
    editErrorBannerEl.hidden = false;
  } finally {
    editSaveBtnEl.disabled = false;
    editSaveBtnEl.textContent = "Save Changes";
  }
}

// ==========================================================================
// Delete Modal
// ==========================================================================

function openDeleteModal(expense) {
  state.deletingId = expense.id;
  const name = expense.name || "Untitled Expense";
  deleteConfirmTextEl.textContent = `Are you sure you want to delete "${name}" (${formatPeso(expense.amount)})? This action cannot be undone.`;
  deleteModalEl.hidden = false;
  deleteConfirmBtnEl.focus();
}

function closeDeleteModal() {
  state.deletingId = null;
  deleteModalEl.hidden = true;
}

async function handleDeleteConfirm() {
  if (!state.deletingId || !state.uid || !db) return;
  if (!state.expenses.some(expense => expense.id === state.deletingId)) {
    closeDeleteModal();
    showBanner("This expense is not part of your account.", "error");
    return;
  }

  deleteConfirmBtnEl.disabled = true;
  deleteConfirmBtnEl.textContent = "Deleting...";

  try {
    await deleteDoc(doc(db, ...expensePath(state.uid, state.deletingId)));
    closeDeleteModal();
    showBanner("Expense deleted.", "success");
  } catch (error) {
    console.error("Error deleting expense:", error);
    closeDeleteModal();
    showBanner(
      error && error.code === "permission-denied"
        ? "Permission denied by Firestore rules. Allow write access to delete expenses."
        : "Unable to delete expense. Please try again.",
      "error"
    );
  } finally {
    deleteConfirmBtnEl.disabled = false;
    deleteConfirmBtnEl.textContent = "Delete";
  }
}

function subscribeToExpenses(uid) {
  if (!isFirebaseConfigured || !db) {
    state.loaded = true;
    renderTransactions();
    return () => {};
  }

  return onSnapshot(
    collection(db, ...expensesPath(uid)),
    (snapshot) => {
      state.expenses = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data()
      }));
      state.loaded = true;
      state.error = null;
      populateCategoryFilter();
      renderTransactions();
    },
    (error) => {
      console.error("Error listening to expense records:", error);
      state.loaded = true;
      state.error =
        "Unable to load expenses from Firestore. Check your Firebase rules and connection.";
      renderTransactions();
    }
  );
}

function initTransactionsPage(user) {
  Object.assign(state, {
    uid: user.uid,
    expenses: [],
    loaded: false,
    error: null,
    editingId: null,
    deletingId: null
  });
  initSidebar();
  renderCurrentDate();

  filterSearchEl.addEventListener("input", renderTransactions);
  filterCategoryEl.addEventListener("change", renderTransactions);
  filterPeriodEl.addEventListener("change", renderTransactions);
  clearFiltersBtnEl.addEventListener("click", resetFilters);

  editCategoryEl.addEventListener("change", toggleEditCustomCategory);
  editFormEl.addEventListener("submit", handleEditSubmit);
  editModalCloseEl.addEventListener("click", closeEditModal);
  editCancelBtnEl.addEventListener("click", closeEditModal);
  editModalEl.addEventListener("click", (event) => {
    if (event.target === editModalEl) closeEditModal();
  });

  deleteModalCloseEl.addEventListener("click", closeDeleteModal);
  deleteCancelBtnEl.addEventListener("click", closeDeleteModal);
  deleteConfirmBtnEl.addEventListener("click", handleDeleteConfirm);
  deleteModalEl.addEventListener("click", (event) => {
    if (event.target === deleteModalEl) closeDeleteModal();
  });

  return subscribeToExpenses(state.uid);
}

bootProtectedPage(initTransactionsPage);

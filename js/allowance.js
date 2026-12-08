import { renderBudgetSummary } from "./planning.js";
import { initAllowancePlanning, renderAllowancePlanning } from "./allowance-planning.js";
import { db, isFirebaseConfigured } from "./firebase-config.js";
import { renderAllowanceTracker, currentTopUps, selectActiveAllowance,
  activationTime, renderNextAllowance, dateInputValue, parseLocalDate, allowancePeriodStart, appendTopUp } from "./finance-ui.js";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  runTransaction,
  serverTimestamp,
  updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const state = {
  allowances: [],
  expenses: [],
  allowancesLoaded: false,
  expensesLoaded: false,
  allowancesError: null,
  expensesError: null,
  editingId: null,
  deletingId: null,
  deletingTopUpId: null
};

// DOM Elements
const currentDateEl = document.getElementById("current-date");
const statusBannerEl = document.getElementById("status-banner");




const formEl = document.getElementById("allowance-form");
const formTitleEl = document.getElementById("allowance-form-title");
const formSubtitleEl = document.getElementById("allowance-form-subtitle");
const amountInputEl = document.getElementById("allowance-amount");
const periodSelectEl = document.getElementById("allowance-period");
const notesInputEl = document.getElementById("allowance-notes");
const nextDateInputEl = document.getElementById("next-allowance-date");
const topUpFormEl = document.getElementById("top-up-form");
const topUpAmountEl = document.getElementById("top-up-amount");
const topUpDateEl = document.getElementById("top-up-date");
const topUpNotesEl = document.getElementById("top-up-notes");
const topUpSubmitEl = document.getElementById("top-up-submit");
let topUpSaving = false;
let payoutEditOpened = false;
const submitBtnEl = document.getElementById("allowance-submit-btn");
const cancelEditBtnEl = document.getElementById("allowance-cancel-edit-btn");

const historyContentEl = document.getElementById("allowance-history-content");
const historySummaryEl = document.getElementById("allowance-history-summary");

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
      if (!deleteModalEl.hidden) {
        closeDeleteModal();
      } else if (sidebarEl.classList.contains("is-open")) {
        closeSidebar();
      }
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

function getTimestampMillis(value) {
  const parsed = parseDateValue(value);
  return parsed ? parsed.getTime() : 0;
}

function formatDisplayDateTime(value) {
  const date = parseDateValue(value);
  if (!date) return "—";
  return new Intl.DateTimeFormat("en-PH", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(date);
}

function normalizePeriod(period) {
  const normalized = String(period || "").trim().toLowerCase();
  if (normalized === "daily") return "daily";
  if (normalized === "weekly") return "weekly";
  return null;
}

function getPeriodLabel(period) {
  if (period === "daily") return "Daily";
  if (period === "weekly") return "Weekly";
  return "Not set";
}

function getSortedAllowances() {
  return [...state.allowances].sort((a, b) => {
    const diff = getTimestampMillis(b.updatedAt) - getTimestampMillis(a.updatedAt);
    if (diff !== 0) return diff;
    return getTimestampMillis(b.createdAt) - getTimestampMillis(a.createdAt);
  });
}

function getActiveAllowance() {
  return selectActiveAllowance(state.allowances);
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

function createEmptyState(title, description) {
  const wrapper = document.createElement("div");
  wrapper.className = "empty-state";

  const iconBox = document.createElement("div");
  iconBox.className = "empty-state-icon";
  iconBox.setAttribute("aria-hidden", "true");
  iconBox.innerHTML = `
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
      <path d="M19 7V4a1 1 0 0 0-1-1H5a2 2 0 0 0 0 4h15a1 1 0 0 1 1 1v4h-3a2 2 0 0 0 0 4h3a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1"></path>
      <path d="M3 5v14a2 2 0 0 0 2 2h15a1 1 0 0 0 1-1v-4"></path>
    </svg>`;

  const heading = document.createElement("p");
  heading.className = "empty-state-title";
  heading.textContent = title;

  const text = document.createElement("p");
  text.className = "empty-state-text";
  text.textContent = description;

  wrapper.append(iconBox, heading, text);
  return wrapper;
}

function renderSummary(activeAllowance) {
  const summary = renderBudgetSummary(activeAllowance, state.expenses, formatPeso);
  if (state.allowancesLoaded && state.expensesLoaded) {
    renderAllowanceTracker(document.getElementById("allowance-tracker"), summary.total, summary.spent, activeAllowance?.period, formatPeso);
  }
}

function renderHistory(activeAllowance) {
  historyContentEl.innerHTML = "";

  if (!state.allowancesLoaded) {
    return;
  }

  if (state.allowances.length === 0) {
    historySummaryEl.textContent = "No allowances saved yet.";
    historyContentEl.appendChild(
      createEmptyState(
        "No allowance configured",
        "Use the form to save your first daily or weekly allowance."
      )
    );
    return;
  }

  const countLabel =
    state.allowances.length === 1
      ? "1 saved allowance"
      : `${state.allowances.length} saved allowances`;
  historySummaryEl.textContent = `${countLabel}. Use an allowance to make it active. Editing keeps the current selection.`;

  const tableWrapper = document.createElement("div");
  tableWrapper.className = "transactions-table-wrapper";

  const table = document.createElement("table");
  table.className = "transactions-table";

  const thead = document.createElement("thead");
  const headerRow = document.createElement("tr");
  for (const label of ["Period", "Amount", "Notes", "Updated", "Actions"]) {
    const th = document.createElement("th");
    th.scope = "col";
    th.textContent = label;
    headerRow.appendChild(th);
  }
  thead.appendChild(headerRow);

  const tbody = document.createElement("tbody");
  for (const allowance of getSortedAllowances()) {
    const period = normalizePeriod(allowance.period);
    const isActive = activeAllowance && allowance.id === activeAllowance.id;

    const row = document.createElement("tr");

    const periodCell = document.createElement("td");
    const periodBadge = document.createElement("span");
    periodBadge.className = "tx-category";
    const periodDot = document.createElement("span");
    periodDot.className = "tx-category-dot";
    periodDot.style.backgroundColor = isActive ? "#16a34a" : "#94a3b8";
    const periodText = document.createElement("span");
    periodText.textContent = getPeriodLabel(period);
    periodBadge.append(periodDot, periodText);
    periodCell.appendChild(periodBadge);

    if (isActive) {
      const activeBadge = document.createElement("span");
      activeBadge.className = "badge badge-accent allowance-active-badge";
      activeBadge.textContent = "Active";
      periodCell.appendChild(activeBadge);
    }

    const amountCell = document.createElement("td");
    amountCell.className = "tx-amount";
    amountCell.textContent = formatPeso(allowance.amount);

    const notesCell = document.createElement("td");
    notesCell.className = "tx-date";
    notesCell.textContent =
      typeof allowance.notes === "string" && allowance.notes.trim()
        ? allowance.notes.trim()
        : "—";

    const updatedCell = document.createElement("td");
    updatedCell.className = "tx-date";
    updatedCell.textContent = formatDisplayDateTime(
      allowance.updatedAt || allowance.createdAt
    );

    const actionsCell = document.createElement("td");
    const actionsGroup = document.createElement("div");
    actionsGroup.className = "tx-actions";

    const editBtn = document.createElement("button");
    editBtn.type = "button";
    editBtn.className = "btn btn-secondary btn-sm";
    editBtn.textContent = "Edit";
    editBtn.addEventListener("click", () => startEditAllowance(allowance));

    const deleteBtn = document.createElement("button");
    deleteBtn.type = "button";
    deleteBtn.className = "btn btn-danger btn-sm";
    deleteBtn.textContent = "Delete";
    deleteBtn.addEventListener("click", () => openDeleteModal(allowance));

    actionsGroup.append(editBtn, deleteBtn);
    if (!isActive) {
      const useBtn = document.createElement("button");
      useBtn.type = "button";
      useBtn.className = "btn btn-secondary btn-sm";
      useBtn.textContent = "Use this";
      useBtn.addEventListener("click", async () => {
        useBtn.disabled = true;
        try {
          await updateDoc(doc(db, "allowances", allowance.id), { activatedAt: serverTimestamp() });
          showBanner("Active allowance changed.", "success");
        } catch (error) {
          console.error("Unable to activate allowance:", error);
          showBanner("Unable to change the active allowance. Please try again.", "error");
          useBtn.disabled = false;
        }
      });
      actionsGroup.prepend(useBtn);
    }
    actionsCell.appendChild(actionsGroup);

    row.append(periodCell, amountCell, notesCell, updatedCell, actionsCell);
    tbody.appendChild(row);
  }

  table.append(thead, tbody);
  tableWrapper.appendChild(table);
  historyContentEl.appendChild(tableWrapper);
}

function renderAllowancePage() {
  const loadError = state.allowancesError || state.expensesError;
  if (loadError) {
    showBanner(loadError, "error");
  } else if (!isFirebaseConfigured) {
    showBanner(
      "Firebase is not configured yet. Update js/firebase-config.js with your Firebase project credentials.",
      "warning"
    );
  }

  const activeAllowance = getActiveAllowance();
  renderSummary(activeAllowance);
  renderNextAllowance(document.getElementById("next-allowance"), activeAllowance);
  renderTopUps(activeAllowance);
  renderAllowancePlanning(activeAllowance, state.expenses);
  renderHistory(activeAllowance);
  if (activeAllowance && !payoutEditOpened && new URLSearchParams(location.search).get("edit") === "active") {
    payoutEditOpened = true;
    startEditAllowance(activeAllowance);
    nextDateInputEl.focus();
  }
}

// ==========================================================================
// Allowance Form
// ==========================================================================

function resetForm() {
  state.editingId = null;
  formEl.reset();
  periodSelectEl.value = "weekly";
  formTitleEl.textContent = "Set Allowance";
  formSubtitleEl.textContent = "Set a starting amount. Extra money received is recorded as a top-up.";
  submitBtnEl.textContent = "Save Allowance";
  cancelEditBtnEl.hidden = true;
}

function startEditAllowance(allowance) {
  state.editingId = allowance.id;
  amountInputEl.value = Number(allowance.amount) || "";
  periodSelectEl.value = normalizePeriod(allowance.period) || "weekly";
  notesInputEl.value = allowance.notes || "";
  nextDateInputEl.value = allowance.nextAllowanceDate || "";
  formTitleEl.textContent = "Update Allowance";
  formSubtitleEl.textContent = "Editing does not change which allowance is active.";
  submitBtnEl.textContent = "Update Allowance";
  cancelEditBtnEl.hidden = false;
  amountInputEl.focus();
  formEl.scrollIntoView({ behavior: "smooth", block: "start" });
}

function setSubmitting(isSubmitting) {
  submitBtnEl.disabled = isSubmitting;
  submitBtnEl.textContent = isSubmitting
    ? "Saving..."
    : state.editingId
      ? "Update Allowance"
      : "Save Allowance";
}

async function handleFormSubmit(event) {
  event.preventDefault();
  hideBanner();

  if (!isFirebaseConfigured || !db) {
    showBanner(
      "Firebase is not configured yet. Update js/firebase-config.js before saving an allowance.",
      "warning"
    );
    return;
  }

  const amount = Number.parseFloat(amountInputEl.value);
  const period = normalizePeriod(periodSelectEl.value);
  const notes = notesInputEl.value.trim();
  const nextAllowanceDate = nextDateInputEl.value;

  if (!Number.isFinite(amount) || amount <= 0 || !Number.isSafeInteger(Math.round(amount * 100))
      || Math.abs(amount * 100 - Math.round(amount * 100)) > 0.000001) {
    showBanner("Enter a positive allowance amount with no more than two decimal places.", "error");
    amountInputEl.focus();
    return;
  }

  if (!period) {
    showBanner("Please select a valid allowance period.", "error");
    periodSelectEl.focus();
    return;
  }
  if (nextAllowanceDate && !parseLocalDate(nextAllowanceDate)) {
    showBanner("Choose a valid next allowance date.", "error");
    nextDateInputEl.focus();
    return;
  }

  const isEditing = Boolean(state.editingId);
  setSubmitting(true);

  try {
    if (isEditing) {
      const reference = doc(db, "allowances", state.editingId);
      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reference);
        if (!snapshot.exists()) throw new Error("Allowance no longer exists.");
        transaction.update(reference, {
          amount, period, notes, nextAllowanceDate,
          activatedAt: activationTime(snapshot.data()) || new Date(0),
          updatedAt: serverTimestamp()
        });
      });
      showBanner(
        `Updated ${getPeriodLabel(period).toLowerCase()} allowance to ${formatPeso(amount)}.`,
        "success"
      );
    } else {
      await addDoc(collection(db, "allowances"), {
        amount,
        period,
        notes,
        nextAllowanceDate,
        activatedAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      });
      showBanner(
        `Saved ${getPeriodLabel(period).toLowerCase()} allowance of ${formatPeso(amount)}.`,
        "success"
      );
    }
    resetForm();
  } catch (error) {
    console.error("Error saving allowance to Firestore:", error);
    if (error && error.code === "permission-denied") {
      showBanner(
        "Permission denied by Firestore rules. Allow write access on the allowances collection in Firebase Console.",
        "error"
      );
    } else {
      showBanner(
        "Unable to save allowance to Firestore. Please check your connection and try again.",
        "error"
      );
    }
  } finally {
    setSubmitting(false);
  }
}

async function updateTopUps(allowanceId, update) {
  const reference = doc(db, "allowances", allowanceId);
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) throw new Error("This allowance no longer exists. Choose another allowance.");
    const allowance = snapshot.data();
    transaction.update(reference, {
      topUps: update(allowance),
      activatedAt: activationTime(allowance) || new Date(0)
    });
  });
}

function renderTopUps(active) {
  document.getElementById("top-up-fields").disabled = !active || topUpSaving;
  const context = document.getElementById("top-up-context");
  context.textContent = active
    ? `Adds to the active ${getPeriodLabel(normalizePeriod(active.period)).toLowerCase()} allowance. Top-ups apply to the received date's period and do not carry forward.`
    : "Create an allowance below before adding money received.";
  topUpDateEl.min = dateInputValue(allowancePeriodStart(active?.period, new Date()));
  topUpDateEl.max = dateInputValue();
  const list = document.getElementById("top-up-history");
  list.replaceChildren();
  const receipts = currentTopUps(active).sort((a, b) => b.date.localeCompare(a.date));
  if (!receipts.length) {
    const text = document.createElement("p");
    text.className = "tracker-caption";
    text.textContent = "No top-ups in this period.";
    list.append(text);
  }
  for (const receipt of receipts) {
    const row = document.createElement("div");
    row.className = "top-up-row";
    const detail = document.createElement("div");
    const name = document.createElement("p");
    name.textContent = receipt.notes || "Allowance top-up";
    const date = document.createElement("span");
    date.className = "tracker-caption";
    date.textContent = new Intl.DateTimeFormat("en-PH", { month: "short", day: "numeric", year: "numeric" }).format(parseLocalDate(receipt.date));
    detail.append(name, date);
    const amount = document.createElement("strong");
    amount.textContent = `+${formatPeso(receipt.amount)}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "btn btn-danger btn-sm";
    remove.textContent = "Remove";
    remove.setAttribute("aria-label", `Remove ${formatPeso(receipt.amount)} top-up from ${receipt.date}`);
    remove.addEventListener("click", () => {
      state.deletingId = active.id;
      state.deletingTopUpId = receipt.id;
      document.getElementById("delete-modal-title").textContent = "Remove top-up";
      deleteConfirmTextEl.textContent = `Remove this ${formatPeso(receipt.amount)} top-up? Your available allowance will decrease by this amount.`;
      deleteModalEl.hidden = false;
      deleteConfirmBtnEl.focus();
    });
    row.append(detail, amount, remove);
    list.append(row);
  }
}

async function handleTopUpSubmit(event) {
  event.preventDefault();
  const active = getActiveAllowance();
  if (!active || !db || topUpSaving) return;
  const receipt = {
    id: crypto.randomUUID(), amount: Number(topUpAmountEl.value),
    date: topUpDateEl.value, notes: topUpNotesEl.value.trim()
  };
  try {
    appendTopUp(active, receipt);
  } catch (error) {
    document.getElementById("top-up-status").textContent = error.message;
    return;
  }
  topUpSaving = true;
  renderTopUps(active);
  topUpSubmitEl.textContent = "Saving…";
  document.getElementById("top-up-status").textContent = "";
  try {
    await updateTopUps(active.id, allowance => appendTopUp(allowance, receipt));
    topUpFormEl.reset();
    topUpDateEl.value = dateInputValue();
    document.getElementById("top-up-status").textContent = `Added ${formatPeso(receipt.amount)} to your allowance.`;
  } catch (error) {
    console.error("Unable to save top-up:", error);
    document.getElementById("top-up-status").textContent = error.code === "permission-denied"
      ? "Unable to save: allowance write access was denied."
      : "Unable to save this top-up. Check your connection and try again.";
  } finally {
    topUpSaving = false;
    topUpSubmitEl.textContent = "Add top-up";
    renderTopUps(getActiveAllowance());
  }
}

// Delete confirmation

function openDeleteModal(allowance) {
  state.deletingTopUpId = null;
  document.getElementById("delete-modal-title").textContent = "Delete allowance";
  state.deletingId = allowance.id;
  const periodLabel = getPeriodLabel(normalizePeriod(allowance.period));
  deleteConfirmTextEl.textContent = `Are you sure you want to delete the ${periodLabel.toLowerCase()} allowance of ${formatPeso(allowance.amount)}? This action cannot be undone.`;
  deleteModalEl.hidden = false;
  deleteConfirmBtnEl.focus();
}

function closeDeleteModal() {
  state.deletingId = null;
  state.deletingTopUpId = null;
  deleteModalEl.hidden = true;
}

async function handleDeleteConfirm() {
  if (!state.deletingId || !db) return;

  deleteConfirmBtnEl.disabled = true;
  deleteConfirmBtnEl.textContent = "Deleting...";

  try {
    if (state.deletingTopUpId) {
      const topUpId = state.deletingTopUpId;
      await updateTopUps(state.deletingId, allowance => (allowance.topUps || []).filter(item => item.id !== topUpId));
    } else {
      await deleteDoc(doc(db, "allowances", state.deletingId));
    }
    if (!state.deletingTopUpId && state.editingId === state.deletingId) {
      resetForm();
    }
    closeDeleteModal();
    showBanner("Entry deleted.", "success");
  } catch (error) {
    console.error("Error deleting allowance:", error);
    closeDeleteModal();
    showBanner(
      error && error.code === "permission-denied"
        ? "Permission denied by Firestore rules. Allow write access to delete allowances."
        : "Unable to delete allowance. Please try again.",
      "error"
    );
  } finally {
    deleteConfirmBtnEl.disabled = false;
    deleteConfirmBtnEl.textContent = "Delete";
  }
}

// ==========================================================================
// Firestore Subscriptions
// ==========================================================================

function subscribeToFirestore() {
  if (!isFirebaseConfigured || !db) {
    state.allowancesLoaded = true;
    state.expensesLoaded = true;
    renderAllowancePage();
    return;
  }

  onSnapshot(
    collection(db, "allowances"),
    (snapshot) => {
      state.allowances = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data()
      }));
      state.allowancesLoaded = true;
      state.allowancesError = null;
      renderAllowancePage();
    },
    (error) => {
      console.error("Error listening to allowances collection:", error);
      state.allowancesLoaded = true;
      state.allowancesError =
        "Unable to load allowances from Firestore. Check your Firebase rules and connection.";
      renderAllowancePage();
    }
  );

  onSnapshot(
    collection(db, "expenses"),
    (snapshot) => {
      state.expenses = snapshot.docs.map((item) => ({
        id: item.id,
        ...item.data()
      }));
      state.expensesLoaded = true;
      state.expensesError = null;
      renderAllowancePage();
    },
    (error) => {
      console.error("Error listening to expenses collection:", error);
      state.expensesLoaded = true;
      state.expensesError =
        "Unable to load expense records from Firestore. Check your Firebase rules and connection.";
      renderAllowancePage();
    }
  );
}

function initAllowancePage() {
  initSidebar();
  renderCurrentDate();
  initAllowancePlanning(() => ({ allowance: getActiveAllowance(), expenses: state.expenses }), formatPeso);

  formEl.addEventListener("submit", handleFormSubmit);
  topUpFormEl.addEventListener("submit", handleTopUpSubmit);
  topUpDateEl.value = dateInputValue();
  document.getElementById("next-allowance").addEventListener("click", event => {
    if (!event.target.closest("[data-edit-payout]")) return;
    const active = getActiveAllowance();
    if (active) {
      event.preventDefault();
      startEditAllowance(active);
      nextDateInputEl.focus();
    }
  });
  cancelEditBtnEl.addEventListener("click", resetForm);

  deleteModalCloseEl.addEventListener("click", closeDeleteModal);
  deleteCancelBtnEl.addEventListener("click", closeDeleteModal);
  deleteConfirmBtnEl.addEventListener("click", handleDeleteConfirm);
  deleteModalEl.addEventListener("click", (event) => {
    if (event.target === deleteModalEl) closeDeleteModal();
  });

  subscribeToFirestore();
}

initAllowancePage();

import { bootProtectedPage } from "./auth.js";
import { allowancePath, expensesPath } from "./account-data.js";
import { db, isFirebaseConfigured } from "./firebase-config.js";
import { moneyCents } from "./planning.js";
import { dateInputValue, parseLocalDate, activationTime } from "./finance-ui.js";
import { renderShortcuts, saveShortcut } from "./shortcuts.js";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const currentDateEl = document.getElementById("current-date");
const statusBannerEl = document.getElementById("status-banner");

const formEl = document.getElementById("add-expense-form");
const nameInputEl = document.getElementById("expense-name");
const amountInputEl = document.getElementById("expense-amount");
const categorySelectEl = document.getElementById("expense-category");
const customCategoryGroupEl = document.getElementById("custom-category-group");
const customCategoryInputEl = document.getElementById("custom-category");
const dateInputEl = document.getElementById("expense-date");
const notesInputEl = document.getElementById("expense-notes");
const submitBtnEl = document.getElementById("submit-btn");
const schoolCostEl = document.getElementById("expense-school-cost");
let reservePayment = null;
let currentUid = null;
let submitting = false;
let draftBlocked = false;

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

function getTodayLocalISO() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

  currentDateEl.textContent = formatted;
  currentDateEl.setAttribute("datetime", getTodayLocalISO());
}

function formatPeso(value) {
  const numeric = Number(value);
  const safeValue = Number.isFinite(numeric) ? numeric : 0;
  return `₱${Math.abs(safeValue).toLocaleString("en-PH", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })}`;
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

function toggleCustomCategoryField() {
  const isCustom = categorySelectEl.value === "__custom__";
  customCategoryGroupEl.hidden = !isCustom;
  customCategoryInputEl.required = isCustom;
  if (!isCustom) {
    customCategoryInputEl.value = "";
  }
}

function setSubmitting(isSubmitting) {
  submitting = isSubmitting;
  submitBtnEl.disabled = isSubmitting;
  document.getElementById("save-shortcut").disabled = isSubmitting;
  submitBtnEl.textContent = isSubmitting ? "Saving..." : "Save Expense";
}

async function handleFormSubmit(event) {
  event.preventDefault();
  if (submitting) return;
  if (!currentUid) { showBanner("Sign in again before saving expenses.", "error"); return; }
  if (draftBlocked) { showBanner("This reserved payment is unavailable. Reload or open Add Expense without a reserve.", "error"); return; }
  hideBanner();

  if (!isFirebaseConfigured || !db) {
    showBanner(
      "Firebase is not configured yet. Update js/firebase-config.js before saving expenses.",
      "warning"
    );
    return;
  }

  const name = nameInputEl.value.trim();
  const amount = Number.parseFloat(amountInputEl.value);
  const selectedCategory = categorySelectEl.value;
  const category =
    selectedCategory === "__custom__"
      ? customCategoryInputEl.value.trim()
      : selectedCategory.trim();
  const date = dateInputEl.value.trim();
  const notes = notesInputEl.value.trim();

  if (!name) {
    showBanner("Please enter an expense name.", "error");
    nameInputEl.focus();
    return;
  }

  if (!Number.isFinite(amount) || amount <= 0) {
    showBanner("Please enter a valid amount greater than ₱0.00.", "error");
    amountInputEl.focus();
    return;
  }
  try { moneyCents(amount); } catch (error) { showBanner(error.message, "error"); return; }

  if (!category) {
    showBanner("Please enter a custom category name.", "error");
    customCategoryInputEl.focus();
    return;
  }

  if (!parseLocalDate(date) || (reservePayment && date > dateInputValue())) {
    showBanner("Choose a valid date. Reserved payments must be dated today or earlier.", "error");
    dateInputEl.focus();
    return;
  }

  setSubmitting(true);

  try {
    const expense = { name, amount, category, date, notes, schoolCost: schoolCostEl.value, ownerUid: currentUid, createdAt: serverTimestamp() };
    if (reservePayment) {
      const uid = currentUid;
      const reference = doc(db, ...allowancePath(uid, reservePayment.allowanceId));
      const expenseRef = doc(collection(db, ...expensesPath(uid)));
      await runTransaction(db, async transaction => {
        const snapshot = await transaction.get(reference);
        if (!snapshot.exists()) throw new Error("This allowance no longer exists.");
        const allowance = snapshot.data();
        if (allowance.ownerUid !== uid) throw new Error("This allowance does not belong to your account.");
        if (!(allowance.reserves || []).some(item => item.id === reservePayment.reserveId)) throw new Error("This reserve was already paid or released. Reload before recording another payment.");
        transaction.set(expenseRef, { ...expense, reserveId: reservePayment.reserveId });
        transaction.update(reference, { reserves: allowance.reserves.filter(item => item.id !== reservePayment.reserveId), activatedAt: activationTime(allowance) || new Date(0), updatedAt: serverTimestamp() });
      });
    } else {
      await addDoc(collection(db, ...expensesPath(currentUid)), expense);
    }
    let shortcutWarning = "";
    if (document.getElementById("save-shortcut").checked) {
      try { saveShortcut(expense); } catch { shortcutWarning = " Expense saved, but this browser could not keep the shortcut."; }
    }
    reservePayment = null;
    document.getElementById("expense-review-note").hidden = true;

    formEl.reset();
    dateInputEl.value = getTodayLocalISO();
    toggleCustomCategoryField();
    renderShortcuts(document.getElementById("expense-shortcuts"), formatPeso);
    showBanner(`Saved "${name}" (${formatPeso(amount)}) under ${category}.${shortcutWarning}`, "success");
    nameInputEl.focus();
  } catch (error) {
    console.error("Error saving expense to Firestore:", error);
    if (error && error.code === "permission-denied") {
      showBanner(
        "Permission denied by Firestore rules. Allow write access on the expenses collection in Firebase Console to save expenses.",
        "error"
      );
    } else {
      showBanner(error.code ? "Unable to save expense. Check your connection and try again." : error.message, "error");
    }
  } finally {
    setSubmitting(false);
  }
}

function initAddExpensePage(user) {
  currentUid = user.uid;
  reservePayment = null;
  draftBlocked = false;
  initSidebar();
  renderCurrentDate();
  renderShortcuts(document.getElementById("expense-shortcuts"), formatPeso);
  loadExpenseDraft();

  if (dateInputEl) {
    dateInputEl.value = getTodayLocalISO();
  }

  if (!isFirebaseConfigured) {
    showBanner(
      "Firebase is not configured yet. Update js/firebase-config.js with your Firebase project credentials.",
      "warning"
    );
  }

  if (categorySelectEl) {
    categorySelectEl.addEventListener("change", toggleCustomCategoryField);
    toggleCustomCategoryField();
  }

  if (formEl) {
    formEl.addEventListener("submit", handleFormSubmit);
  }
}

bootProtectedPage(initAddExpensePage);

async function loadExpenseDraft() {
  const params = new URLSearchParams(location.search);
  const prefill = (name, amount, category, schoolCost = "") => {
    nameInputEl.value = name.slice(0, 80);
    amountInputEl.value = amount;
    const known = [...categorySelectEl.options].some(option => option.value === category);
    categorySelectEl.value = known ? category : "__custom__";
    toggleCustomCategoryField();
    if (!known) customCategoryInputEl.value = category.slice(0, 40);
    schoolCostEl.value = ["fare", "lunch"].includes(schoolCost) ? schoolCost : "";
    const note = document.getElementById("expense-review-note");
    note.hidden = false;
    note.textContent = "Review the amount, category, and date, then save. Nothing has been recorded yet.";
  };
  if (params.has("reserve") && params.has("allowance")) {
    draftBlocked = true;
    submitBtnEl.disabled = true;
    try {
      if (!db || !currentUid) throw new Error("Connect your allowance data before recording this payment.");
      const snapshot = await getDoc(doc(db, ...allowancePath(currentUid, params.get("allowance"))));
      const reserve = snapshot.exists() && snapshot.data().ownerUid === currentUid
        && (snapshot.data().reserves || []).find(item => item.id === params.get("reserve"));
      if (!reserve) throw new Error("This reserve was already paid or released.");
      reservePayment = { allowanceId: snapshot.id, reserveId: reserve.id };
      prefill(reserve.name, reserve.amount, "Others");
      document.getElementById("expense-review-note").textContent = "Saving records this payment and releases the full reserve. If the actual cost differs, edit the amount first.";
    } catch (error) { showBanner(error.message, "error"); return; }
    submitBtnEl.disabled = false;
    draftBlocked = false;
  } else if (params.has("name") && params.has("amount")) {
    try {
      const amount = Number(params.get("amount"));
      if (moneyCents(amount) <= 0) throw new Error("Invalid shortcut amount.");
      prefill(params.get("name"), amount, params.get("category") || "Others", params.get("schoolCost"));
    } catch (error) { showBanner(error.message, "error"); }
  }
}

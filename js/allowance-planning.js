import { db } from "./firebase-config.js";
import { allowancePath, expensesPath } from "./account-data.js";
import { collection, doc, getDocs, runTransaction, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { activationTime, dateInputValue, allowancePeriodStart } from "./finance-ui.js";
import { addReserve, makeCloseout, moneyCents, periodBounds, reservedEssentials } from "./planning.js";

let readState, money, readUid, loadedPlanId = null, saving = false;
const el = id => document.getElementById(id);

async function saveChange(change, allowanceId = readState().allowance?.id) {
  const uid = readUid ? readUid() : null;
  if (!allowanceId || !uid || !db) throw new Error("Create an allowance first.");
  const reference = doc(db, ...allowancePath(uid, allowanceId));
  await runTransaction(db, async transaction => {
    const snapshot = await transaction.get(reference);
    if (!snapshot.exists()) throw new Error("This allowance no longer exists.");
    const current = snapshot.data();
    if (current.ownerUid !== uid) throw new Error("This allowance does not belong to your account.");
    transaction.update(reference, { ...change(current), activatedAt: activationTime(current) || new Date(0), updatedAt: serverTimestamp() });
  });
}

async function submit(form, action) {
  if (saving) return;
  saving = true;
  const status = form.querySelector('[role="status"]');
  status.textContent = "Saving…";
  form.querySelector("fieldset").disabled = true;
  try {
    await action();
    status.textContent = "Saved.";
  } catch (error) {
    console.error("Planning update failed:", error);
    status.textContent = error.code ? "Unable to save. Check your connection and allowance permissions." : error.message;
  } finally {
    saving = false;
    const data = readState();
    renderAllowancePlanning(data.allowance, data.expenses);
  }
}

function renderCloseoutPreview() {
  const { allowance, expenses } = readState();
  if (!allowance) return;
  try {
    const draft = makeCloseout({ ...allowance, amount: Number(el("closeout-base").value) }, expenses,
      el("closeout-date").value, el("closeout-action").value);
    el("closeout-preview").textContent = `${draft.start} – ${draft.end}: ${money(draft.total)} allowance − ${money(draft.spent)} spent = ${money(draft.remaining)} left. ${draft.remaining < 0 ? "No money to move." : money(draft.amount) + (draft.action === "carry" ? " will carry into the current period." : " will go to savings.")}`;
  } catch (error) {
    el("closeout-preview").textContent = error.message;
  }
}

export function initAllowancePlanning(getState, formatMoney, getUid) {
  readState = getState;
  money = formatMoney;
  readUid = getUid;
  el("reserve-form").addEventListener("submit", event => {
    event.preventDefault();
    const reserve = { id: crypto.randomUUID(), name: el("reserve-name").value.trim(),
      amount: Number(el("reserve-amount").value), date: el("reserve-date").value };
    submit(event.currentTarget, async () => {
      await saveChange(active => ({ reserves: addReserve(active, reserve) }));
      el("reserve-form").reset();
      el("reserve-date").value = dateInputValue();
    });
  });
  el("school-form").addEventListener("submit", event => {
    event.preventDefault();
    const plan = { enabled: el("school-enabled").checked,
      days: [...el("school-days").querySelectorAll("input:checked")].map(input => Number(input.value)),
      fare: Number(el("school-fare").value), lunch: Number(el("school-lunch").value) };
    submit(event.currentTarget, async () => {
      moneyCents(plan.fare); moneyCents(plan.lunch);
      if (plan.enabled && (!plan.days.length || plan.fare + plan.lunch <= 0)) throw new Error("Choose class days and at least one daily cost.");
      await saveChange(() => ({ schoolPlan: plan }));
    });
  });
  el("closeout-form").addEventListener("submit", event => {
    event.preventDefault();
    const value = el("closeout-date").value, action = el("closeout-action").value, amount = Number(el("closeout-base").value);
    const allowanceId = readState().allowance?.id;
    submit(event.currentTarget, async () => {
      moneyCents(amount);
      const uid = readUid ? readUid() : null;
      if (!uid) throw new Error("Sign in again before closing a period.");
      const snapshot = await getDocs(collection(db, ...expensesPath(uid)));
      const expenses = snapshot.docs.map(item => ({ id: item.id, ...item.data() }));
      await saveChange(active => {
        const entry = makeCloseout({ ...active, amount }, expenses, value, action);
        return { closeouts: [...(active.closeouts || []), { ...entry, baseAmount: amount }] };
      }, allowanceId);
    });
  });
  for (const id of ["closeout-date", "closeout-action", "closeout-base"]) el(id).addEventListener("input", renderCloseoutPreview);
}

export function renderAllowancePlanning(active, expenses) {
  for (const id of ["reserve-form", "school-form", "closeout-form"]) el(id).querySelector("fieldset").disabled = !active || saving;
  if (!active) {
    el("reserve-list").textContent = "Create an allowance to set money aside.";
    return;
  }
  const bounds = periodBounds(active.period);
  el("reserve-date").min = dateInputValue(bounds.start);
  el("reserve-date").max = dateInputValue(bounds.end);
  if (loadedPlanId !== active.id) {
    loadedPlanId = active.id;
    el("reserve-date").value = dateInputValue();
    el("school-enabled").checked = !!active.schoolPlan?.enabled;
    for (const checkbox of el("school-days").querySelectorAll("input")) checkbox.checked = (active.schoolPlan?.days || [1, 2, 3, 4, 5]).includes(Number(checkbox.value));
    el("school-fare").value = active.schoolPlan?.fare || 0;
    el("school-lunch").value = active.schoolPlan?.lunch || 0;
    const previous = allowancePeriodStart(active.period);
    previous.setDate(previous.getDate() - 1);
    el("closeout-date").value = dateInputValue(previous);
    el("closeout-date").max = dateInputValue(previous);
    el("closeout-base").value = active.amount;
  }
  const list = el("reserve-list");
  list.replaceChildren();
  for (const reserve of active.reserves || []) {
    const row = document.createElement("div"); row.className = "top-up-row";
    const detail = document.createElement("div");
    const label = document.createElement("p"); label.textContent = reserve.name;
    const meta = document.createElement("span"); meta.className = "tracker-caption";
    meta.textContent = `Due ${reserve.date}${reserve.date < dateInputValue(bounds.start) ? " · Previous period, excluded from current reserve" : ""}`;
    detail.append(label, meta);
    const amount = document.createElement("strong"); amount.textContent = money(reserve.amount);
    const pay = document.createElement("a"); pay.className = "btn btn-secondary btn-sm"; pay.textContent = "Record payment";
    pay.href = `add-expense.html?allowance=${encodeURIComponent(active.id)}&reserve=${encodeURIComponent(reserve.id)}`;
    const release = document.createElement("button"); release.type = "button"; release.className = "btn btn-secondary btn-sm"; release.textContent = "Release";
    release.addEventListener("click", () => submit(el("reserve-form"), () => saveChange(current => ({ reserves: (current.reserves || []).filter(item => item.id !== reserve.id) }))));
    row.append(detail, amount, pay, release); list.append(row);
  }
  if (!list.children.length) list.textContent = "No essential reserves yet.";
  const reserved = reservedEssentials(active, expenses);
  el("school-preview").textContent = active.schoolPlan?.enabled
    ? `${reserved.schoolDays} class ${reserved.schoolDays === 1 ? "day" : "days"} left · ${money(reserved.school)} set aside`
    : "School plan is off.";
  const closeouts = active.closeouts || [];
  el("savings-total").textContent = money(closeouts.filter(item => item.action === "savings").reduce((sum, item) => sum + Math.round(item.amount * 100), 0) / 100);
  const history = el("closeout-history"); history.replaceChildren();
  for (const entry of [...closeouts].reverse()) {
    const row = document.createElement("p"); row.className = "tracker-caption";
    row.textContent = `${entry.start} – ${entry.end} · ${money(entry.amount)} ${entry.action === "carry" ? "carried forward" : "moved to savings"}${entry.remaining < 0 ? " · Over budget: " + money(-entry.remaining) : ""}`;
    history.append(row);
  }
  renderCloseoutPreview();
}

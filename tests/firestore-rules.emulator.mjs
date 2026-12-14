/**
 * Firestore security rules test. Requires the Firestore emulator:
 *   npm run test:rules
 *
 * These tests exercise the real rules through the emulator. They are kept out
 * of `npm test` so the unit suite can run without Java or emulator downloads.
 */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  initializeTestEnvironment, assertFails, assertSucceeds
} from "@firebase/rules-unit-testing";
import {
  addDoc, collection, deleteDoc, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc
} from "firebase/firestore";
import { ALLOWED_EMAILS } from "../js/auth-policy.js";
import { expensesPath, expensePath, allowancesPath, allowancePath } from "../js/account-data.js";

const PROJECT_ID = "demo-pennytracker";
const ACCOUNT_A = "accountA_uid_001";
const ACCOUNT_B = "accountB_uid_002";

function claims(email = ALLOWED_EMAILS[0]) {
  return {
    email,
    email_verified: true,
    firebase: { sign_in_provider: "google.com" }
  };
}

const validExpense = overrides => ({
  ownerUid: ACCOUNT_A,
  name: "Lunch",
  amount: 120,
  category: "Food",
  date: "2026-12-08",
  notes: "",
  schoolCost: "",
  createdAt: serverTimestamp(),
  ...overrides
});

const validAllowance = overrides => ({
  ownerUid: ACCOUNT_A,
  amount: 1000,
  period: "weekly",
  notes: "",
  nextAllowanceDate: "",
  activatedAt: serverTimestamp(),
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...overrides
});

let testEnv;

test.before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8") }
  });
});

test.after(async () => {
  await testEnv?.cleanup();
});

test.beforeEach(async () => {
  await testEnv.clearFirestore();
});

function asA() { return testEnv.authenticatedContext(ACCOUNT_A, claims()).firestore(); }
function asB() { return testEnv.authenticatedContext(ACCOUNT_B, claims(ALLOWED_EMAILS[1])).firestore(); }

async function seedOwnExpense(db, uid, overrides = {}) {
  const ref = doc(collection(db, ...expensesPath(uid)));
  await assertSucceeds(setDoc(ref, validExpense({ ownerUid: uid, ...overrides })));
  return ref;
}

async function seedOwnAllowance(db, uid, overrides = {}) {
  const ref = doc(collection(db, ...allowancesPath(uid)));
  await assertSucceeds(setDoc(ref, validAllowance({ ownerUid: uid, ...overrides })));
  return ref;
}

test("each account reads only its own expenses", async () => {
  const a = asA(), b = asB();
  const own = await seedOwnExpense(a, ACCOUNT_A);
  await assertSucceeds(getDoc(own));
  await assertFails(getDoc(doc(b, ...expensePath(ACCOUNT_A, own.id))));

  const aList = await assertSucceeds(getDocs(collection(a, ...expensesPath(ACCOUNT_A))));
  assert.equal(aList.size, 1);
  const bList = await assertSucceeds(getDocs(collection(b, ...expensesPath(ACCOUNT_B))));
  assert.equal(bList.size, 0);
});

test("each account reads only its own allowances", async () => {
  const a = asA(), b = asB();
  const own = await seedOwnAllowance(a, ACCOUNT_A);
  await assertSucceeds(getDoc(own));
  await assertFails(getDoc(doc(b, ...allowancePath(ACCOUNT_A, own.id))));

  const bList = await assertSucceeds(getDocs(collection(b, ...allowancesPath(ACCOUNT_B))));
  assert.equal(bList.size, 0);
});

test("account B cannot edit or delete account A records", async () => {
  const a = asA(), b = asB();
  const expense = await seedOwnExpense(a, ACCOUNT_A);
  const allowance = await seedOwnAllowance(a, ACCOUNT_A);

  await assertFails(updateDoc(doc(b, ...expensePath(ACCOUNT_A, expense.id)), { amount: 1 }));
  await assertFails(deleteDoc(doc(b, ...expensePath(ACCOUNT_A, expense.id))));
  await assertFails(updateDoc(doc(b, ...allowancePath(ACCOUNT_A, allowance.id)), { amount: 1 }));
  await assertFails(deleteDoc(doc(b, ...allowancePath(ACCOUNT_A, allowance.id))));

  const stillExpense = await assertSucceeds(getDoc(doc(a, ...expensePath(ACCOUNT_A, expense.id))));
  assert.equal(stillExpense.data().amount, 120);
  const stillAllowance = await assertSucceeds(getDoc(doc(a, ...allowancePath(ACCOUNT_A, allowance.id))));
  assert.equal(stillAllowance.data().amount, 1000);
});

test("an account cannot create records under another uid or claim another owner", async () => {
  const a = asA(), b = asB();
  await assertFails(setDoc(doc(collection(b, ...expensesPath(ACCOUNT_A))), validExpense()));
  await assertFails(setDoc(doc(collection(a, ...expensesPath(ACCOUNT_B))), validExpense({ ownerUid: ACCOUNT_B })));
  await assertFails(setDoc(doc(collection(a, ...allowancesPath(ACCOUNT_A))), validAllowance({ ownerUid: ACCOUNT_B })));
});

test("each account creates and manages its own expenses and allowances", async () => {
  const a = asA();
  const created = await assertSucceeds(addDoc(collection(a, ...expensesPath(ACCOUNT_A)), validExpense()));
  await assertSucceeds(updateDoc(created, { amount: 200, notes: "edited" }));
  const updated = await assertSucceeds(getDoc(created));
  assert.equal(updated.data().amount, 200);
  assert.equal(updated.data().ownerUid, ACCOUNT_A);
  await assertSucceeds(deleteDoc(created));
  const removed = await assertSucceeds(getDoc(created));
  assert.equal(removed.exists(), false);

  const allowance = await seedOwnAllowance(a, ACCOUNT_A);
  await assertSucceeds(updateDoc(allowance, {
    topUps: [{ id: "t1", amount: 50, date: "2026-12-08" }],
    updatedAt: serverTimestamp()
  }));
  const withTopUp = await assertSucceeds(getDoc(allowance));
  assert.equal(withTopUp.data().topUps[0].amount, 50);
  await assertSucceeds(deleteDoc(allowance));
});

test("unapproved and signed-out clients are denied every financial path", async () => {
  const approved = asA();
  const expense = await seedOwnExpense(approved, ACCOUNT_A);

  const other = testEnv.authenticatedContext("other_uid", claims("other@gmail.com")).firestore();
  await assertFails(getDoc(doc(other, ...expensePath(ACCOUNT_A, expense.id))));
  await assertFails(setDoc(doc(collection(other, ...expensesPath("other_uid"))), validExpense({ ownerUid: "other_uid" })));

  const anonymous = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anonymous, ...expensePath(ACCOUNT_A, expense.id))));
  await assertFails(getDoc(doc(anonymous, ...expensePath("other_uid", "any"))));
});

test("legacy root records stay untouched and invisible to every account", async () => {
  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "expenses", "legacy-expense"), {
      name: "Legacy lunch", amount: 99, category: "Food", date: "2026-01-01", notes: ""
    });
    await setDoc(doc(db, "allowances", "legacy-allowance"), {
      amount: 500, period: "weekly", notes: "Legacy plan"
    });
  });

  const a = asA();
  await assertFails(getDoc(doc(a, "expenses", "legacy-expense")));
  await assertFails(getDoc(doc(a, "allowances", "legacy-allowance")));
  await assertFails(getDocs(collection(a, "expenses")));
  await assertFails(getDocs(collection(a, "allowances")));
  await assertFails(setDoc(doc(a, "expenses", "new-root"), validExpense()));

  const aExpenses = await assertSucceeds(getDocs(collection(a, ...expensesPath(ACCOUNT_A))));
  const aAllowances = await assertSucceeds(getDocs(collection(a, ...allowancesPath(ACCOUNT_A))));
  assert.equal(aExpenses.size, 0);
  assert.equal(aAllowances.size, 0);

  await testEnv.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    const expense = await getDoc(doc(db, "expenses", "legacy-expense"));
    const allowance = await getDoc(doc(db, "allowances", "legacy-allowance"));
    assert.equal(expense.data().amount, 99);
    assert.equal(allowance.data().amount, 500);
    assert.equal(expense.data().ownerUid, undefined);
    assert.equal(allowance.data().ownerUid, undefined);
  });
});

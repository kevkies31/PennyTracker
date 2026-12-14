import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  allowancesPath, allowancePath, expensesPath, expensePath, accountPath,
  isAccountUid, pathBelongsToAccount, requireAccountUid,
  USERS_COLLECTION, EXPENSES_COLLECTION, ALLOWANCES_COLLECTION
} from "../js/account-data.js";

const ACCOUNT_A = "uidAccountA123";
const ACCOUNT_B = "uidAccountB456";

test("expenses and allowances live under the signed-in uid only", () => {
  assert.deepEqual(expensesPath(ACCOUNT_A), [USERS_COLLECTION, ACCOUNT_A, EXPENSES_COLLECTION]);
  assert.deepEqual(allowancesPath(ACCOUNT_A), [USERS_COLLECTION, ACCOUNT_A, ALLOWANCES_COLLECTION]);
  assert.deepEqual(expensePath(ACCOUNT_A, "expense-1"), [USERS_COLLECTION, ACCOUNT_A, EXPENSES_COLLECTION, "expense-1"]);
  assert.deepEqual(allowancePath(ACCOUNT_A, "allowance-1"), [USERS_COLLECTION, ACCOUNT_A, ALLOWANCES_COLLECTION, "allowance-1"]);
  assert.deepEqual(accountPath(ACCOUNT_B, EXPENSES_COLLECTION), [USERS_COLLECTION, ACCOUNT_B, EXPENSES_COLLECTION]);
});

test("one account's path can never address another account's data", () => {
  assert.notDeepEqual(expensesPath(ACCOUNT_A), expensesPath(ACCOUNT_B));
  assert.notDeepEqual(allowancePath(ACCOUNT_A, "same-id"), allowancePath(ACCOUNT_B, "same-id"));
  assert.equal(pathBelongsToAccount(expensesPath(ACCOUNT_A), ACCOUNT_A), true);
  assert.equal(pathBelongsToAccount(expensesPath(ACCOUNT_A), ACCOUNT_B), false);
  assert.equal(pathBelongsToAccount(expensePath(ACCOUNT_A, "e1"), ACCOUNT_B), false);
  assert.equal(pathBelongsToAccount(allowancePath(ACCOUNT_B, "a1"), ACCOUNT_A), false);
  assert.equal(pathBelongsToAccount([USERS_COLLECTION, ACCOUNT_A], ACCOUNT_A), false);
  assert.equal(pathBelongsToAccount([USERS_COLLECTION, ACCOUNT_A, "other", "x"], ACCOUNT_A), false);
});

test("malformed uids and record ids cannot escape the account path", () => {
  for (const uid of [null, undefined, "", "a/b", "../uid", "uid ", 12, "uid.1", "uid\n"]) {
    assert.equal(isAccountUid(uid), false);
    assert.throws(() => requireAccountUid(uid));
    assert.throws(() => expensesPath(uid));
    assert.throws(() => expensesPath("../" + ACCOUNT_B));
  }
  for (const id of ["", ".", "..", "a/b", 12, null]) {
    assert.throws(() => expensePath(ACCOUNT_A, id));
    assert.throws(() => allowancePath(ACCOUNT_A, id));
  }
  assert.throws(() => accountPath(ACCOUNT_A, "settings"));
});

function pageSource(name) {
  return fs.readFileSync(new URL(`../js/${name}.js`, import.meta.url), "utf8");
}

test("no page reads, writes, or listens to the legacy root collections", () => {
  const pages = ["dashboard", "transactions", "add-expense", "allowance", "allowance-planning"];
  for (const page of pages) {
    const source = pageSource(page);
    assert.doesNotMatch(source, /collection\(\s*db\s*,\s*["'](?:expenses|allowances)["']/,
      `${page}.js must not use a root collection`);
    assert.doesNotMatch(source, /doc\(\s*db\s*,\s*["'](?:expenses|allowances)["']/,
      `${page}.js must not use a root document`);
  }
});

test("every account read and write is built from the uid path helpers", () => {
  const expectations = {
    dashboard: [/collection\(db, \.\.\.allowancesPath\(uid\)\)/, /collection\(db, \.\.\.expensesPath\(uid\)\)/],
    transactions: [/collection\(db, \.\.\.expensesPath\(uid\)\)/, /doc\(db, \.\.\.expensePath\(state\.uid, state\.editingId\)\)/,
      /doc\(db, \.\.\.expensePath\(state\.uid, state\.deletingId\)\)/],
    "add-expense": [/doc\(db, \.\.\.allowancePath\(uid, reservePayment\.allowanceId\)\)/,
      /doc\(collection\(db, \.\.\.expensesPath\(uid\)\)\)/, /addDoc\(collection\(db, \.\.\.expensesPath\(currentUid\)\)/,
      /doc\(db, \.\.\.allowancePath\(currentUid, params\.get\("allowance"\)\)\)/],
    allowance: [/collection\(db, \.\.\.allowancesPath\(uid\)\)/, /collection\(db, \.\.\.expensesPath\(uid\)\)/,
      /doc\(db, \.\.\.allowancePath\(state\.uid, state\.editingId\)\)/,
      /doc\(db, \.\.\.allowancePath\(state\.uid, state\.deletingId\)\)/,
      /addDoc\(collection\(db, \.\.\.allowancesPath\(state\.uid\)\)/],
    "allowance-planning": [/doc\(db, \.\.\.allowancePath\(uid, allowanceId\)\)/,
      /getDocs\(collection\(db, \.\.\.expensesPath\(uid\)\)\)/]
  };
  for (const [page, patterns] of Object.entries(expectations)) {
    const source = pageSource(page);
    for (const pattern of patterns) assert.match(source, pattern, `${page}.js is missing ${pattern}`);
  }
});

test("new records store the authenticated owner uid and writes guard against another owner", () => {
  const expense = pageSource("add-expense");
  assert.match(expense, /ownerUid: currentUid/);
  assert.match(expense, /allowance\.ownerUid !== uid/);
  assert.match(pageSource("allowance"), /ownerUid: state\.uid/);
  assert.match(pageSource("allowance"), /allowance\.ownerUid !== state\.uid/);
  assert.match(pageSource("allowance-planning"), /current\.ownerUid !== uid/);
});

test("Firestore rules scope both collections to the authenticated uid", () => {
  const rules = fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  assert.match(rules, /function ownsAccount\(uid\)/);
  assert.match(rules, /request\.auth\.uid == uid/);
  assert.match(rules, /match \/users\/\{uid\}\/expenses\/\{expenseId\}/);
  assert.match(rules, /match \/users\/\{uid\}\/allowances\/\{allowanceId\}/);
  assert.doesNotMatch(rules, /match \/(?:expenses|allowances)\/\{[^}]+\} \{\s*allow (?:read|write)[^;]*: if approvedGoogleAccount/);
  assert.match(rules, /match \/\{document=\*\*\} \{\s*allow read, write: if false;/);
});

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { ALLOWED_EMAILS, isApprovedAccount, safeReturnPath } from "../js/auth-policy.js";

const claims = email => ({ email, email_verified: true, firebase: { sign_in_provider: "google.com" } });

test("only the two approved verified Google accounts pass", () => {
  for (const email of ALLOWED_EMAILS) assert.equal(isApprovedAccount(claims(email)), true);
  assert.equal(isApprovedAccount(claims("someone@gmail.com")), false);
  assert.equal(isApprovedAccount(claims("mandeelegasann@gmail.com.evil.example")), false);
  assert.equal(isApprovedAccount({ ...claims(ALLOWED_EMAILS[0]), email_verified: false }), false);
  assert.equal(isApprovedAccount({ ...claims(ALLOWED_EMAILS[0]), firebase: { sign_in_provider: "password" } }), false);
  assert.equal(isApprovedAccount({ ...claims(ALLOWED_EMAILS[0]), firebase: { sign_in_provider: "anonymous" } }), false);
  assert.equal(isApprovedAccount(null), false);
  assert.equal(isApprovedAccount({ email: ALLOWED_EMAILS[0] }), false);
});

test("sign-in return paths preserve tracker links and reject open redirects", () => {
  for (const path of ["index.html", "allowance.html?edit=active#allowance-form", "transactions.html", "add-expense.html?reserve=123&allowance=abc"]) assert.equal(safeReturnPath(path), path);
  for (const path of [null, "https://evil.example", "//evil.example", "javascript:alert(1)", "login.html", "../index.html", "index.html\n", "index.html\\evil"]) assert.equal(safeReturnPath(path), "index.html");
});

test("local Firestore policy uses the same account list and checks provider and verification", () => {
  const rules = fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8");
  const emails = [...rules.matchAll(/'([^']+@[^']+)'/g)].map(match => match[1]);
  assert.deepEqual(emails.sort(), [...ALLOWED_EMAILS].sort());
  assert.match(rules, /request\.auth != null/);
  assert.match(rules, /email_verified == true/);
  assert.match(rules, /sign_in_provider == 'google\.com'/);
  assert.equal((rules.match(/allow (?:read, delete|create|update): if approvedGoogleAccount\(\)/g) || []).length, 6);
  assert.equal((rules.match(/validExpense\(request.resource.data\)/g) || []).length, 2);
  assert.equal((rules.match(/validAllowance\(request.resource.data\)/g) || []).length, 2);
  assert.equal((rules.match(/updatedAt == request.time/g) || []).length, 2);
});

test("every tracker page boots behind the authentication gate", () => {
  for (const [page, script, init] of [["index.html", "dashboard", "initDashboard"], ["allowance.html", "allowance", "initAllowancePage"], ["transactions.html", "transactions", "initTransactionsPage"], ["add-expense.html", "add-expense", "initAddExpensePage"]]) {
    const html = fs.readFileSync(new URL(`../${page}`, import.meta.url), "utf8");
    const js = fs.readFileSync(new URL(`../js/${script}.js`, import.meta.url), "utf8");
    assert.match(html, /<html[^>]+data-auth-pending/);
    assert.match(html, /id="auth-loading"/);
    assert.ok(js.includes(`bootProtectedPage(${init});`));
    assert.doesNotMatch(js, new RegExp(`^${init}\\(\\);`, "m"));
  }
});

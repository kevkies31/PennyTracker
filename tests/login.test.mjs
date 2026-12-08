import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { isApprovedAccount, safeReturnPath } from "../js/auth-policy.js";

test("popup failures show the Firebase error code and allow another attempt", async () => {
  const button = { disabled: true, addEventListener(_name, callback) { this.click = callback; } };
  const message = { textContent: "" };
  let listener;
  const context = vm.createContext({ auth: {}, isApprovedAccount, safeReturnPath, URLSearchParams,
    document: { getElementById: id => id === "google-sign-in" ? button : message },
    location: { search: "" }, console: { error() {} },
    GoogleAuthProvider: class { setCustomParameters() {} },
    onIdTokenChanged: (_auth, callback) => { listener = callback; },
    signInWithPopup: async () => { throw { code: "auth/unauthorized-domain" }; }
  });
  const source = fs.readFileSync(new URL("../js/login.js", import.meta.url), "utf8")
    .replace(/^import[\s\S]*?from "[^"]+";\r?\n/gm, "");
  vm.runInContext(source, context);
  await listener(null);
  await button.click();
  assert.match(message.textContent, /auth\/unauthorized-domain/);
  assert.match(message.textContent, /Firebase Authentication settings/);
  assert.equal(button.disabled, false);
});

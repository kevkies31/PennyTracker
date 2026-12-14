import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { isApprovedAccount, safeReturnPath } from "../js/auth-policy.js";

function guard() {
  const attrs = new Set(["data-auth-pending"]), nodes = new Map();
  const element = () => ({ children: [], textContent: "", hidden: true, setAttribute() {}, addEventListener() {},
    append(...items) { this.children.push(...items); }, replaceChildren(...items) { this.children = items; } });
  const node = id => { if (!nodes.has(id)) nodes.set(id, element()); return nodes.get(id); };
  let callback, boots = 0;
  const state = { currentUser: null };
  const redirects = [];
  const reloads = [];
  const timers = new Map();
  let timerId = 0;
  const context = vm.createContext({ auth: state, isApprovedAccount, safeReturnPath, URLSearchParams,
    setTimeout: callback => { timers.set(++timerId, callback); return timerId; },
    clearTimeout: id => timers.delete(id),
    console: { error() {} },
    window: { addEventListener() {} },
    location: { pathname: "/allowance.html", search: "?edit=active", hash: "#allowance-form",
      replace: value => redirects.push(value), reload: () => reloads.push(true) },
    document: { documentElement: { setAttribute: name => attrs.add(name), removeAttribute: name => attrs.delete(name) },
      getElementById: node, querySelector: node, createElement: element },
    onIdTokenChanged: (_auth, listener) => { callback = listener; },
    getIdTokenResult: async user => { if (user.fail) throw Error("Offline"); return { claims: user.claims }; },
    signOut: async () => { state.currentUser = null; }
  });
  const source = fs.readFileSync(new URL("../js/auth.js", import.meta.url), "utf8")
    .replace(/^import[\s\S]*?from "[^"]+";\r?\n/gm, "").replace(/^export /gm, "");
  vm.runInContext(source + "\nglobalThis.boot = bootProtectedPage;", context);
  return { attrs, nodes, state, redirects, reloads, get boots() { return boots; },
    showSlowCheck: () => { for (const callback of timers.values()) callback(); timers.clear(); },
    start: (init = () => boots++) => context.boot(init),
    change: async user => { state.currentUser = user; await callback(user); }
  };
}

function user(email = "mandeelegasann@gmail.com") {
  return { uid: email, email, claims: { email, email_verified: true, firebase: { sign_in_provider: "google.com" } } };
}

test("signed-out visits never initialize a tracker page and keep its content hidden", async () => {
  const app = guard(); await app.start();
  assert.equal(app.boots, 0);
  await app.change(null);
  assert.equal(app.boots, 0);
  assert.equal(app.attrs.has("data-auth-pending"), true);
  assert.match(app.redirects[0], /^login\.html\?next=/);
  assert.match(decodeURIComponent(app.redirects[0]), /allowance\.html\?edit=active#allowance-form/);
});

test("fast sign-in stays silent while slow checks and failures remain visible", async () => {
  const fast = guard(); await fast.start();
  assert.equal(fast.nodes.get("auth-loading").hidden, true);
  await fast.change(user()); fast.showSlowCheck();
  assert.equal(fast.nodes.get("auth-loading").hidden, true);
  assert.equal(fast.attrs.has("data-auth-pending"), false);
  const slow = guard(); await slow.start(); slow.showSlowCheck();
  assert.equal(slow.nodes.get("auth-loading").hidden, false);
  assert.equal(slow.attrs.has("data-auth-pending"), true);
  await slow.change({ ...user(), fail: true });
  assert.equal(slow.nodes.get("auth-loading").hidden, false);
});

test("approved account initializes once, then sign-out hides the page and redirects", async () => {
  const app = guard(); await app.start();
  await app.change(user()); await app.change(user());
  assert.equal(app.boots, 1);
  assert.equal(app.attrs.has("data-auth-pending"), false);
  await app.change(null);
  assert.equal(app.attrs.has("data-auth-pending"), true);
  assert.equal(app.redirects.length, 1);
});

test("unapproved users and failed token verification never initialize a tracker page", async () => {
  const denied = guard(); await denied.start(); await denied.change(user("other@gmail.com"));
  assert.equal(denied.boots, 0);
  assert.match(denied.redirects[0], /reason=denied/);
  const offline = guard(); await offline.start(); await offline.change({ ...user(), fail: true });
  assert.equal(offline.boots, 0);
  assert.equal(offline.attrs.has("data-auth-pending"), true);
  assert.equal(offline.nodes.get("auth-loading").children.length, 2);
});

test("account data starts with the authenticated uid and stops on sign-out", async () => {
  const app = guard();
  const uids = [];
  let cleanups = 0;
  await app.start(account => {
    uids.push(account.uid);
    return () => { cleanups++; };
  });
  await app.change(user());
  await app.change(user());
  assert.deepEqual(uids, ["mandeelegasann@gmail.com"]);
  assert.equal(cleanups, 0);
  await app.change(null);
  assert.equal(cleanups, 1);
  assert.equal(app.attrs.has("data-auth-pending"), true);
  assert.match(app.redirects[0], /^login\.html\?next=/);
});

test("switching to another account reloads instead of reusing loaded financial state", async () => {
  const app = guard();
  let cleanups = 0;
  await app.start(() => () => { cleanups++; });
  await app.change(user());
  await app.change(user("sungjinwoo095@gmail.com"));
  assert.equal(cleanups, 1);
  assert.equal(app.reloads.length, 1);
  assert.equal(app.attrs.has("data-auth-pending"), true);
});

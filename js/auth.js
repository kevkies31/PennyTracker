import { auth } from "./firebase-config.js";
import { isApprovedAccount, safeReturnPath } from "./auth-policy.js";
import { onIdTokenChanged, getIdTokenResult, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

function loginUrl(reason = "") {
  const next = safeReturnPath(location.pathname.split("/").pop() + location.search + location.hash);
  const params = new URLSearchParams({ next });
  if (reason) params.set("reason", reason);
  return `login.html?${params}`;
}

function hidePage() {
  document.documentElement.setAttribute("data-auth-pending", "");
}

function showAccount(user) {
  const footer = document.querySelector(".sidebar-footer");
  const account = document.createElement("div");
  account.className = "account-menu";
  const label = document.createElement("span");
  label.className = "account-email";
  label.textContent = user.email;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn btn-secondary btn-sm";
  button.textContent = "Sign out";
  const status = document.createElement("p");
  status.className = "account-status";
  status.setAttribute("role", "status");
  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      await signOut(auth);
      hidePage();
      location.replace("login.html");
    } catch {
      button.disabled = false;
      status.textContent = "Could not sign out. Please try again.";
    }
  });
  account.append(label, button, status);
  footer.replaceChildren(account);
}

export async function bootProtectedPage(init) {
  const loading = document.getElementById("auth-loading");
  let waitTimer;
  const stopWaiting = () => {
    clearTimeout(waitTimer);
    loading.hidden = true;
  };
  const startWaiting = () => {
    stopWaiting();
    waitTimer = setTimeout(() => { loading.hidden = false; }, 500);
  };
  let startedUid = null;
  let stopListeners = null;
  const stopStarted = () => {
    if (typeof stopListeners === "function") {
      try { stopListeners(); } catch (error) { console.error("Failed to stop account data listeners:", error); }
    }
    stopListeners = null;
    startedUid = null;
  };
  window.addEventListener("pagehide", () => { stopStarted(); stopWaiting(); hidePage(); });
  window.addEventListener("pageshow", event => { if (event.persisted) location.reload(); });
  const fail = () => {
    stopStarted();
    stopWaiting();
    hidePage();
    loading.hidden = false;
    loading.replaceChildren();
    const message = document.createElement("p");
    message.textContent = "Unable to verify your sign-in. Reload to try again.";
    const link = document.createElement("a");
    link.href = loginUrl();
    link.textContent = "Go to sign-in";
    loading.append(message, link);
  };
  if (!auth) { location.replace(loginUrl("configuration")); return; }
  startWaiting();
  onIdTokenChanged(auth, async user => {
    hidePage();
    startWaiting();
    if (!user) {
      stopStarted();
      stopWaiting();
      location.replace(loginUrl());
      return;
    }
    try {
      const token = await getIdTokenResult(user);
      if (auth.currentUser?.uid !== user.uid) return;
      if (!isApprovedAccount(token.claims)) {
        stopStarted();
        stopWaiting();
        hidePage();
        location.replace(loginUrl("denied"));
        return;
      }
      if (startedUid && startedUid !== user.uid) {
        // Never reuse another account's loaded financial state.
        stopStarted();
        stopWaiting();
        location.reload();
        return;
      }
      if (startedUid !== user.uid) {
        showAccount(user);
        const cleanup = init(user);
        stopListeners = typeof cleanup === "function" ? cleanup : null;
        startedUid = user.uid;
      }
      stopWaiting();
      document.documentElement.removeAttribute("data-auth-pending");
    } catch (error) {
      console.error("Sign-in verification failed:", error);
      fail();
    }
  }, fail);
}

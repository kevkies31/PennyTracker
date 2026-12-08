import { auth } from "./firebase-config.js";
import { isApprovedAccount, safeReturnPath } from "./auth-policy.js";
import { GoogleAuthProvider, signInWithPopup, onIdTokenChanged, getIdTokenResult, signOut } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";

const button = document.getElementById("google-sign-in");
const message = document.getElementById("login-message");
const params = new URLSearchParams(location.search);
const destination = safeReturnPath(params.get("next"));
let signingIn = false;

async function finishSignIn(user) {
  const token = await getIdTokenResult(user);
  if (auth.currentUser?.uid !== user.uid) return;
  if (isApprovedAccount(token.claims)) {
    location.replace(destination);
  } else {
    await signOut(auth);
    message.textContent = "This Google account does not have access. Choose an approved account.";
  }
}

function errorMessage(error) {
  const code = error?.code || "unknown-error";
  const detail = signInErrorDetail(code);
  return `${detail} (${code})`;
}

function signInErrorDetail(code) {
  switch (code) {
    case "auth/unauthorized-domain": return "Sign-in is not enabled for this website address. Add its domain in Firebase Authentication settings.";
    case "auth/operation-not-allowed":
    case "auth/configuration-not-found": return "Google sign-in needs to be enabled in Firebase Authentication.";
    case "auth/popup-blocked": return "Your browser blocked the sign-in window. Allow pop-ups for this site and try again.";
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request": return "Sign-in cancelled. You can try again.";
    case "auth/network-request-failed": return "Could not connect. Check your internet connection and try again.";
    default: return "Could not sign in. Please try again.";
  }
}

if (!auth) {
  message.textContent = "Firebase sign-in is not configured. Check the project setup in README.md.";
} else {
  if (params.get("reason") === "denied") message.textContent = "This account does not have access. Choose an approved Google account.";
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  button.addEventListener("click", async () => {
    if (signingIn) return;
    signingIn = true;
    button.disabled = true;
    message.textContent = "Opening Google sign-in…";
    try {
      const result = await signInWithPopup(auth, provider);
      await finishSignIn(result.user);
    } catch (error) {
      console.error("Google sign-in failed:", error);
      message.textContent = errorMessage(error);
    } finally {
      signingIn = false;
      button.disabled = false;
    }
  });
  onIdTokenChanged(auth, async user => {
    if (signingIn) return;
    if (!user) { button.disabled = false; return; }
    button.disabled = true;
    try { await finishSignIn(user); }
    catch (error) { message.textContent = errorMessage(error); }
    finally { button.disabled = false; }
  }, error => { button.disabled = false; message.textContent = errorMessage(error); });
}

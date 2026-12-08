import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getFirestore } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

/**
 * Firebase configuration placeholder.
 * Replace these placeholder values with your actual Firebase project credentials
 * from Firebase Console -> Project Settings -> Your Apps (Web App).
 *
 * NOTE: This classroom demo stage assumes a shared Firestore dataset without
 * Firebase Authentication. Do not store sensitive personal data in this demo setup.
 */
const firebaseConfig = {
  apiKey: "AIzaSyC0dN3V8WPLjQQYaKRzebIUkGBzPUfExJE",
  authDomain: "pennytracker-a5031.firebaseapp.com",
  projectId: "pennytracker-a5031",
  storageBucket: "pennytracker-a5031.firebasestorage.app",
  messagingSenderId: "312204942065",
  appId: "1:312204942065:web:dde27e843fccb0e66b2750",
  measurementId: "G-P0CSFKKNRW"
};

/**
 * Checks whether the Firebase config placeholders have been replaced.
 * Prevents invalid network requests when the app is first opened before setup.
 */
function hasValidConfig(config) {
  const requiredKeys = ["apiKey", "authDomain", "projectId", "appId"];
  return requiredKeys.every((key) => {
    const value = config[key];
    return typeof value === "string" && value.trim() !== "" && !value.startsWith("YOUR_");
  });
}

export const isFirebaseConfigured = hasValidConfig(firebaseConfig);

let app = null;
let db = null;

if (isFirebaseConfigured) {
  app = initializeApp(firebaseConfig);
  db = getFirestore(app);
}

export { app, db };

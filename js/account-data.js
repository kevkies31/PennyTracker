/**
 * Account-scoped Firestore paths.
 *
 * Financial data lives under users/{uid}/ so the authenticated Firebase user
 * owns every record. The uid is always taken from the active auth session by
 * the caller; no uid or owner field is read from a form, URL, or storage.
 *
 * These helpers return path segments for collection()/doc() so they can be
 * tested without the Firebase SDK:
 *   collection(db, ...expensesPath(uid))
 *   doc(db, ...expensePath(uid, expenseId))
 */

export const USERS_COLLECTION = "users";
export const EXPENSES_COLLECTION = "expenses";
export const ALLOWANCES_COLLECTION = "allowances";

// Firebase Auth uids are opaque strings. Reject path separators and anything
// that could escape the users/{uid} segment.
const UID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export function isAccountUid(value) {
  return typeof value === "string" && UID_PATTERN.test(value);
}

export function requireAccountUid(value) {
  if (!isAccountUid(value)) {
    throw new Error("A signed-in account is required for financial data.");
  }
  return value;
}

function requireDocumentId(value) {
  if (typeof value !== "string" || value.length === 0 || value.length > 1500
      || value.includes("/") || value === "." || value === "..") {
    throw new Error("A valid record id is required.");
  }
  return value;
}

export function accountPath(uid, collectionName) {
  if (![EXPENSES_COLLECTION, ALLOWANCES_COLLECTION].includes(collectionName)) {
    throw new Error("Unknown account collection.");
  }
  return [USERS_COLLECTION, requireAccountUid(uid), collectionName];
}

export function accountDocumentPath(uid, collectionName, documentId) {
  return [...accountPath(uid, collectionName), requireDocumentId(documentId)];
}

export function expensesPath(uid) {
  return accountPath(uid, EXPENSES_COLLECTION);
}

export function allowancesPath(uid) {
  return accountPath(uid, ALLOWANCES_COLLECTION);
}

export function expensePath(uid, expenseId) {
  return accountDocumentPath(uid, EXPENSES_COLLECTION, expenseId);
}

export function allowancePath(uid, allowanceId) {
  return accountDocumentPath(uid, ALLOWANCES_COLLECTION, allowanceId);
}

/**
 * True only when the supplied path is inside users/{uid}/. Used by tests and
 * guards that accept a path built elsewhere.
 */
export function pathBelongsToAccount(path, uid) {
  if (!isAccountUid(uid) || !Array.isArray(path)) return false;
  return path.length >= 3
    && path[0] === USERS_COLLECTION
    && path[1] === uid
    && [EXPENSES_COLLECTION, ALLOWANCES_COLLECTION].includes(path[2]);
}

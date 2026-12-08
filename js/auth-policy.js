export const ALLOWED_EMAILS = [
  "mandeelegasann@gmail.com",
  "sungjinwoo095@gmail.com",
  "axceljordan23@gmail.com",
  "yhaponantonvincent@gmail.com"
];

export function isApprovedAccount(claims) {
  return claims?.email_verified === true
    && claims?.firebase?.sign_in_provider === "google.com"
    && typeof claims.email === "string"
    && ALLOWED_EMAILS.includes(claims.email.toLowerCase());
}

export function safeReturnPath(value) {
  return typeof value === "string" && !/[\\\x00-\x20]/.test(value)
    && /^(index|allowance|transactions|add-expense)\.html(?:[?#].*)?$/.test(value)
    ? value : "index.html";
}

// A referral link is untrusted input; the backend validates attribution.
// Keep Google onboarding attribution in this tab, bound to its authenticated user.
const PENDING_KEY = "signup_promo_code";
const STORAGE_KEY = "bellbee_google_onboarding_referral";
let inMemory = null;

export function referralFromSearch(search) {
  const params = new URLSearchParams(search || "");
  return (
    ["ref", "promo", "promo_code"]
      .map((key) => (params.get(key) || "").trim())
      .find(Boolean) || ""
  );
}

// Save before the Google popup opens; never send this field to /auth/google.
export function stageGoogleReferral(code) {
  const value = String(code || "").trim();
  try {
    if (value) window.sessionStorage.setItem(PENDING_KEY, value);
    else window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* popup callback still has the in-memory value */
  }
}

export function clearGoogleReferral() {
  inMemory = null;
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
    window.sessionStorage.removeItem(PENDING_KEY);
  } catch {
    /* storage unavailable */
  }
}

export function rememberGoogleReferral(userId, code) {
  clearGoogleReferral();
  const value = String(code || "").trim();
  if (!userId || !value) return;
  inMemory = { userId: String(userId), code: value };
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(inMemory));
  } catch {
    /* memory fallback */
  }
}

export function readGoogleReferral(userId) {
  if (!userId) return "";
  let entry = inMemory;
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    if (stored) entry = JSON.parse(stored);
  } catch {
    /* memory fallback */
  }
  return entry?.userId === String(userId) && typeof entry.code === "string"
    ? entry.code
    : "";
}

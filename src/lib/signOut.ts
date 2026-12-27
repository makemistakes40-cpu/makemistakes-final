import { COOKIE_CONSENT_KEY } from "@/lib/cookieConsent";
import { invalidateStorageCache } from "@/lib/storageCache";

/**
 * Ends the session and removes this student's data from the browser, so the next
 * person on a shared computer starts clean. The cookie choice stays: it belongs
 * to the browser, not to the account.
 */
export async function signOut(redirectTo = "/"): Promise<void> {
  const response = await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
  if (!response.ok) throw new Error("Could not sign you out. Please try again.");

  try {
    const consent = localStorage.getItem(COOKIE_CONSENT_KEY);
    localStorage.clear();
    sessionStorage.clear();
    if (consent) localStorage.setItem(COOKIE_CONSENT_KEY, consent);
  } catch {
    // Private windows can block storage. The session itself is already closed.
  }
  invalidateStorageCache();
  window.location.assign(redirectTo);
}

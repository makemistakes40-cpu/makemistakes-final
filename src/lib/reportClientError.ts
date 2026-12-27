/** Tells the server that a page crashed. It never interrupts the student. */
export function reportClientError(error: Error & { digest?: string }): void {
  try {
    const body = JSON.stringify({
      message: error.message.slice(0, 500),
      digest: error.digest,
      path: window.location.pathname,
    });
    void fetch("/api/error-report", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    // Nothing more can be done from a broken page.
  }
}

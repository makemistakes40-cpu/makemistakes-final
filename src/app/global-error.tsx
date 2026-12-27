"use client";

import { useEffect } from "react";
import { reportClientError } from "@/lib/reportClientError";

/** Shown when the page frame itself fails, so it can't rely on the site's styles. */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => reportClientError(error), [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, padding: "80px 24px", background: "#faf9f5", color: "#18181b", fontFamily: "system-ui, sans-serif" }}>
        <main style={{ maxWidth: 560, margin: "0 auto" }}>
          <h1 style={{ fontSize: 30 }}>Something broke on our side</h1>
          <p style={{ lineHeight: 1.6 }}>Work that was already saved is safe. Please try again.</p>
          <button
            type="button"
            onClick={reset}
            style={{ marginTop: 16, padding: "12px 20px", border: 0, borderRadius: 8, background: "#0c199d", color: "#fff", fontWeight: 600, cursor: "pointer" }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}

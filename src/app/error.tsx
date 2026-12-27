"use client";

import { useEffect } from "react";
import MessagePage, { PRIMARY_ACTION, SECONDARY_ACTION } from "@/components/ui/MessagePage";
import { reportClientError } from "@/lib/reportClientError";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => reportClientError(error), [error]);

  return (
    <MessagePage
      title="Something broke on our side"
      actions={
        <>
          <button type="button" onClick={reset} className={PRIMARY_ACTION}>
            Try again
          </button>
          <a href="/dashboard" className={SECONDARY_ACTION}>
            Open my projects
          </a>
        </>
      }
    >
      <p>Work that was already saved is safe. We&apos;ve been told about the problem.</p>
    </MessagePage>
  );
}

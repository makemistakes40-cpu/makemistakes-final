"use client";

import Link from "next/link";
import React, { useState, useSyncExternalStore } from "react";
import { Loader2 } from "lucide-react";

interface SocialButtonsProps {
  label?: string;
  onClick?: () => void;
  callbackUrl?: string;
}

const GOOGLE_ERROR_MESSAGES: Record<string, string> = {
  not_configured:
    "Google Sign-In is not configured yet (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET). Please continue with email.",
  access_denied: "Google sign-in was cancelled. You can try again or continue with email.",
  email_not_verified: "Your Google account email is not verified. Please continue with email.",
  suspended: "This account is suspended. Please write to support@makemistakes.in.",
  invalid_state: "Your sign-in session expired. Please try again.",
};

const emptySubscribe = () => () => {};
const getGoogleErrorFromUrl = (): string | null => {
  if (typeof window === "undefined") return null;
  const code = new URLSearchParams(window.location.search).get("googleError");
  if (!code) return null;
  return (
    GOOGLE_ERROR_MESSAGES[code] ||
    "Could not complete Google Sign-In. Please try again or continue with email."
  );
};
const getServerGoogleError = (): string | null => null;

export default function SocialButtons({
  label = "Continue with Google",
  onClick,
}: SocialButtonsProps) {
  const [redirecting, setRedirecting] = useState(false);
  const [dismissedError, setDismissedError] = useState(false);
  const urlErrorMsg = useSyncExternalStore(
    emptySubscribe,
    getGoogleErrorFromUrl,
    getServerGoogleError
  );
  const errorMsg = dismissedError ? null : urlErrorMsg;

  const handleGoogleAuth = () => {
    if (redirecting) return;
    setDismissedError(true);
    setRedirecting(true);
    onClick?.();

    const originPath =
      typeof window !== "undefined" ? window.location.pathname : "/auth/student/login";
    window.location.href = `/api/auth/google/start?from=${encodeURIComponent(originPath)}`;
  };

  return (
    <div className="space-y-3 pt-1">
      <div className="relative flex items-center py-1">
        <div className="grow border-t border-zinc-200" />
        <span className="mx-3 shrink text-[11px] font-mono uppercase tracking-wider text-zinc-400">
          or
        </span>
        <div className="grow border-t border-zinc-200" />
      </div>

      {errorMsg && (
        <p
          role="alert"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-center text-[11px] leading-relaxed text-amber-900"
        >
          {errorMsg}
        </p>
      )}

      <button
        type="button"
        onClick={handleGoogleAuth}
        disabled={redirecting}
        className="flex h-11 w-full items-center justify-center gap-2.5 rounded-full border border-zinc-200 bg-white px-4 text-xs font-semibold text-zinc-800 shadow-xs transition-all hover:border-zinc-300 hover:bg-zinc-50 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer"
      >
        {redirecting ? (
          <Loader2 className="h-4 w-4 animate-spin text-teal-700" />
        ) : (
          <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.88z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3.01c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.11A12 12 0 0 0 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.27A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.27V6.62H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.11z"
            />
            <path
              fill="#EA4335"
              d="M12 4.77c1.76 0 3.34.61 4.59 1.79l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.11c.95-2.85 3.6-4.96 6.72-4.96z"
            />
          </svg>
        )}
        <span>{redirecting ? "Redirecting to Google..." : label}</span>
      </button>
      <p className="text-center text-[11px] leading-relaxed text-zinc-500">
        By continuing with Google you accept the{" "}
        <Link href="/terms-and-conditions" className="underline">Terms</Link> and the{" "}
        <Link href="/privacy-policy" className="underline">Privacy Policy</Link>.
      </p>
    </div>
  );
}

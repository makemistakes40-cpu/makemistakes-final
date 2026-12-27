"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import BrandLogo from "@/components/ui/BrandLogo";

const VERIFICATION_ATTEMPTS = 5;
const RETRY_DELAY_MS = 1000;

export default function PaymentReturnPage() {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = useState("");
  const [isVerifying, setIsVerifying] = useState(false);

  const verifyPayment = useCallback(
    async () => {
      const id = new URLSearchParams(window.location.search).get("order_id") || "";
      if (!id) {
        setErrorMessage("The payment return did not include an order ID.");
        return;
      }

      setIsVerifying(true);
      setErrorMessage("");

      try {
        let lastError = "Payment verification could not be completed.";
        for (let attempt = 0; attempt < VERIFICATION_ATTEMPTS; attempt += 1) {
          try {
            const response = await fetch("/api/payment/cashfree-verify", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              credentials: "same-origin",
              body: JSON.stringify({ orderId: id }),
            });
            const result = await response.json();

            if (response.ok && result.success) {
              router.replace(`/dashboard/billing/receipt/${encodeURIComponent(id)}`);
              return;
            }

            lastError = result.message || result.error || "Payment verification failed.";
            if (response.status !== 402 && response.status < 500) {
              setErrorMessage(lastError);
              return;
            }
          } catch (error) {
            lastError =
              error instanceof Error
                ? error.message
                : "Payment verification could not be completed.";
          }

          if (attempt < VERIFICATION_ATTEMPTS - 1) {
            await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
          }
        }

        setErrorMessage(
          "Payment confirmation is taking longer than expected. " +
            `Latest verification response: ${lastError}`
        );
      } finally {
        setIsVerifying(false);
      }
    },
    [router]
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void verifyPayment(), 0);
    return () => window.clearTimeout(timer);
  }, [verifyPayment]);

  return (
    <main className="min-h-screen flex items-center justify-center bg-[#FAF9F5] px-6 text-zinc-900">
      <section className="w-full max-w-md space-y-5 rounded-2xl border border-zinc-200 bg-white p-8 text-center">
        <div className="flex justify-center">
          <BrandLogo size="sm" wordmarkVariant="split" />
        </div>
        <h1 className="text-xl font-semibold">
          {isVerifying ? "Confirming your payment…" : "Payment confirmation"}
        </h1>
        <p className="text-sm text-zinc-600">
          {isVerifying
            ? "We’re securely verifying the payment with Cashfree."
            : errorMessage}
        </p>
        {!isVerifying && errorMessage && (
          <button
            type="button"
            onClick={() => void verifyPayment()}
            className="rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800"
          >
            Retry verification
          </button>
        )}
      </section>
    </main>
  );
}

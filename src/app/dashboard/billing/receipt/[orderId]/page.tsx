"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { Printer } from "lucide-react";
import DashboardShell from "@/components/dashboard/DashboardShell";
import type { PaymentReceipt } from "@/lib/paymentReceipt";
import { SUPPORT_EMAIL } from "@/lib/legalConfig";

export default function ReceiptPage() {
  const { orderId } = useParams<{ orderId: string }>();
  const [receipt, setReceipt] = useState<PaymentReceipt | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch(
          `/api/payment/receipt?orderId=${encodeURIComponent(decodeURIComponent(orderId))}`,
          { cache: "no-store" }
        );
        const data = await res.json();
        if (!active) return;
        if (res.ok) setReceipt(data.receipt);
        else setError(data.error || "The receipt could not be loaded.");
      } catch {
        if (active) setError("The receipt could not be loaded. Please check your connection.");
      }
    })();
    return () => {
      active = false;
    };
  }, [orderId]);

  const rows = receipt
    ? [
        ["Paid by", receipt.email],
        ["Plan", receipt.planName],
        [
          "Date",
          new Date(receipt.paidAt).toLocaleDateString("en-IN", {
            dateStyle: "long",
            timeZone: "Asia/Kolkata",
          }),
        ],
        ["Order", receipt.orderId],
        ...(receipt.paymentId ? [["Payment reference", receipt.paymentId]] : []),
      ]
    : [];

  return (
    <DashboardShell>
      <main className="mx-auto w-full max-w-xl flex-1 space-y-5 p-5 sm:p-10">
        <Link
          href="/dashboard/billing"
          className="text-sm text-teal-800 underline underline-offset-4 print:hidden"
        >
          Back to billing
        </Link>
        {error && (
          <p role="alert" className="text-sm text-rose-700">
            {error}
          </p>
        )}
        {!receipt && !error && (
          <p role="status" className="text-sm text-zinc-500">
            Loading your receipt…
          </p>
        )}
        {receipt && (
          <section className="space-y-6 rounded-2xl border border-zinc-200 bg-white p-6 sm:p-8 print:border-0 print:p-0">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h1 className="font-serif text-2xl">Payment receipt</h1>
                <p className="mt-1 text-sm text-zinc-600">MakeMistakes</p>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 px-3 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50 cursor-pointer print:hidden"
              >
                <Printer className="h-4 w-4" /> Print or save
              </button>
            </div>
            <p className="text-3xl font-semibold tabular-nums">
              {new Intl.NumberFormat("en-IN", {
                style: "currency",
                currency: receipt.currency,
                maximumFractionDigits: 2,
              }).format(receipt.amountInPaise / 100)}
              <span className="ml-3 text-sm font-medium text-zinc-600">
                {receipt.status === "REFUNDED" ? "Refunded" : "Paid"}
              </span>
            </p>
            <dl className="divide-y divide-zinc-100 border-t border-zinc-100 text-sm">
              {rows.map(([label, value]) => (
                <div key={label} className="flex justify-between gap-6 py-3">
                  <dt className="shrink-0 text-zinc-600">{label}</dt>
                  <dd className="min-w-0 break-words text-right font-medium text-zinc-900">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs leading-relaxed text-zinc-500">
              This is a payment receipt, not a tax invoice. Questions about a payment? Write to{" "}
              {SUPPORT_EMAIL}.
            </p>
          </section>
        )}
      </main>
    </DashboardShell>
  );
}

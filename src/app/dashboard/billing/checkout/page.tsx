"use client";

import React, { useState, useEffect, Suspense, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Lock,
  Sparkles,
  RefreshCw,
  User,
  Mail,
  Phone,
  QrCode,
  CreditCard,
  Landmark,
  ChevronRight,
  ChevronLeft,
} from "lucide-react";
import { getPlanConfig, type PlanConfig } from "@/lib/plans";
import DashboardShell from "@/components/dashboard/DashboardShell";

// Maps friendly query ids (builder/pro) to canonical tier ids.
const PLAN_ID_ALIASES: Record<string, string> = {
  builder: "BUILDER",
  pro: "PRO",
  build: "BUILDER",
};

const normalizeCheckoutPhone = (raw: string | undefined | null): string => {
  const phone = String(raw ?? "");
  return /^\d{10}$/.test(phone) ? phone : "";
};

interface CheckoutOrderData {
  orderId: string;
  amount?: number;
  userEmail?: string;
  gateway?: string;
  paymentSessionId?: string;
  cashfreeMode?: string;
  sandboxPaymentId?: string;
  sandboxSignature?: string;
}

type CashfreeSdkConstructor = new (opts: { mode: "production" | "sandbox" }) => {
  checkout: (opts: {
    paymentSessionId: string;
    redirectTarget: string;
    onCancel: () => void;
    onFailure: () => void;
  }) => void;
};

interface WindowWithCashfree extends Window {
  Cashfree?: CashfreeSdkConstructor;
}

type CheckoutStep =
  | "REVIEW"
  | "CREATING_ORDER"
  | "WAITING_GATEWAY"
  | "VERIFYING"
  | "SUCCESS"
  | "DELAYED"
  | "FAILED";

// Ordered full-page steps of the checkout journey.
const STEP_ORDER = ["plan", "personal", "method", "confirm"] as const;
type StepKey = (typeof STEP_ORDER)[number];

interface PaymentMethod {
  id: string;
  label: string;
  description: string;
  icon: React.ReactNode;
}

const PAYMENT_METHODS: PaymentMethod[] = [
  {
    id: "upi",
    label: "UPI QR Code & Apps",
    description: "Google Pay, PhonePe, Paytm, BHIM & more",
    icon: <QrCode className="h-5 w-5" />,
  },
  {
    id: "card",
    label: "Credit / Debit Cards",
    description: "Visa, Mastercard, RuPay, Amex",
    icon: <CreditCard className="h-5 w-5" />,
  },
  {
    id: "netbanking",
    label: "Net Banking",
    description: "All major Indian banks supported",
    icon: <Landmark className="h-5 w-5" />,
  },
];

// Persist entered personal + payment details across steps and page refreshes.
const STORAGE_KEY = "makeMistakes.checkout.draft";

interface DraftState {
  email: string;
  name: string;
  phone: string;
  method: string;
}

function loadDraft(): DraftState {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        email: typeof parsed.email === "string" ? parsed.email : "",
        name: typeof parsed.name === "string" ? parsed.name : "",
        phone: typeof parsed.phone === "string" && /^\d{0,10}$/.test(parsed.phone) ? parsed.phone : "",
        method: typeof parsed.method === "string" ? parsed.method : "upi",
      };
    }
  } catch {
    /* ignore */
  }
  return { email: "", name: "", phone: "", method: "upi" };
}

function saveDraft(draft: DraftState) {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {
    /* ignore */
  }
}

function CheckoutContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const rawPlan = searchParams.get("plan") || "";
  const planId = PLAN_ID_ALIASES[rawPlan.toLowerCase()] || rawPlan.toUpperCase();
  const plan: PlanConfig | null = getPlanConfig(planId);
  const validPlan = plan && plan.id !== "FREE" && plan.id !== "MAX" ? plan : null;

  // Current step is carried in the URL so refresh keeps the journey position.
  const rawStep = (searchParams.get("step") || "plan").toLowerCase() as StepKey;
  const stepIndex = STEP_ORDER.indexOf(rawStep);
  const step: StepKey = stepIndex >= 0 ? rawStep : "plan";

  const [stepState, setStepState] = useState<CheckoutStep>("REVIEW");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [draft, setDraft] = useState<DraftState>(loadDraft);
  const [phoneError, setPhoneError] = useState<string | null>(null);
  const [hasInvalidPhoneInput, setHasInvalidPhoneInput] = useState(false);
  const [orderData, setOrderData] = useState<CheckoutOrderData | null>(null);
  const [promoInput, setPromoInput] = useState("");
  const [appliedPromo, setAppliedPromo] = useState<{
    code: string;
    discountInPaise: number;
    finalAmountInPaise: number;
    label?: string;
  } | null>(null);
  const [promoLoading, setPromoLoading] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);

  // Preload Cashfree JS SDK on mount so clicking Open Cashfree Checkout is instant
  useEffect(() => {
    if (typeof window === "undefined") return;
    const win = window as WindowWithCashfree;
    if (win.Cashfree) return;
    const existing = document.querySelector('script[src="https://sdk.cashfree.com/js/v3/cashfree.js"]');
    if (existing) return;
    const script = document.createElement("script");
    script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
    script.async = true;
    document.body.appendChild(script);
  }, []);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Redirect invalid / unavailable plan IDs back to Billing.
  useEffect(() => {
    if (!validPlan) {
      router.replace("/dashboard/billing");
    }
  }, [validPlan, router]);

  // Prefill the account email while keeping name and phone user-entered.
  useEffect(() => {
    (async () => {
      try {
        const headers: Record<string, string> = {};
        const token = localStorage.getItem("auth_token") || localStorage.getItem("token");
        if (token) headers["Authorization"] = `Bearer ${token}`;
        const res = await fetch("/api/settings/profile", { headers, credentials: "same-origin" });
        if (!res.ok) return;
        const data = await res.json();
        if (data.profile) {
          setDraft((prev) => ({
            ...prev,
            email: prev.email || data.profile.email || "",
          }));
        }
      } catch {
        /* non-fatal */
      }
    })();
  }, []);

  useEffect(() => {
    saveDraft(draft);
  }, [draft]);

  const goToStep = useCallback(
    (target: StepKey) => {
      const targetIndex = STEP_ORDER.indexOf(target);
      if (targetIndex < 0) return;
      const params = new URLSearchParams(searchParams.toString());
      params.set("step", target);
      router.push(`/dashboard/billing/checkout?${params.toString()}`, { scroll: true });
    },
    [router, searchParams]
  );

  const continueFromPersonal = () => {
    setErrorMessage(null);
    if (!draft.email || !/\S+@\S+\.\S+/.test(draft.email)) {
      setErrorMessage("Please enter a valid email address for account security binding.");
      return false;
    }
    if (phoneError || !normalizeCheckoutPhone(draft.phone)) {
      setPhoneError("Enter exactly 10 digits using digits only, without +91 or another country code.");
      setErrorMessage("Please enter a valid 10-digit mobile number without a country code.");
      return false;
    }
    if (!draft.name.trim()) {
      setErrorMessage("Please enter your full name for the tax invoice.");
      return false;
    }
    goToStep("method");
    return true;
  };

  const isStandalone = searchParams.get("from") === "plan";

  const renderShell = (children: React.ReactNode) => {
    if (!isStandalone) {
      return <DashboardShell>{children}</DashboardShell>;
    }
    return (
      <div className="min-h-screen bg-[#FAF9F5] flex flex-col">
        <header className="w-full border-b border-zinc-200/80 bg-white/80 backdrop-blur-sm">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-7 w-7 rounded-lg bg-teal-700 text-white font-mono text-xs font-bold flex items-center justify-center">
                &gt;_
              </div>
              <span className="font-serif font-bold text-zinc-900 text-base">MakeMistakes</span>
            </div>
            <button
              type="button"
              onClick={() => router.back()}
              className="text-xs font-mono text-zinc-600 hover:text-zinc-900 transition-colors cursor-pointer"
            >
              &larr; Back to Plans
            </button>
          </div>
        </header>
        <div className="flex-1">{children}</div>
      </div>
    );
  };

  if (!validPlan) {
    return renderShell(
      <main className="min-h-full bg-white flex items-center justify-center px-6">
        <div className="flex items-center gap-3 text-zinc-600 text-sm font-mono">
          <RefreshCw className="h-4 w-4 animate-spin" />
          <span>Redirecting to Billing…</span>
        </div>
      </main>
    );
  }

  const createOrder = async () => {
    const normalizedPhone = normalizeCheckoutPhone(draft.phone);
    if (!draft.email || !/\S+@\S+\.\S+/.test(draft.email)) {
      setErrorMessage("Please enter a valid email address for account security binding.");
      return;
    }
    if (!draft.name.trim()) {
      setErrorMessage("Please enter your full name for the tax invoice.");
      return;
    }
    if (phoneError || !normalizedPhone) {
      setPhoneError("Enter exactly 10 digits using digits only, without +91 or another country code.");
      setErrorMessage("Please enter a valid 10-digit mobile number without a country code.");
      return;
    }

    setStepState("CREATING_ORDER");
    setErrorMessage(null);
    try {
      const res = await fetch("/api/payment/create-order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planId: validPlan.id,
          billingName: draft.name,
          billingPhone: normalizedPhone,
          promoCode: appliedPromo?.code || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.message || data.error || "Failed to create order");
      }
      setOrderData(data.order);
      if (data.order.userEmail) setDraft((p) => ({ ...p, email: data.order.userEmail }));
      setStepState("WAITING_GATEWAY");
      await openCashfreeCheckout(data.order);
    } catch (err: unknown) {
      console.error("Payment initiation error:", err);
      setErrorMessage(err instanceof Error ? err.message : "Failed to initiate payment.");
      setStepState("FAILED");
    }
  };

  const completeSuccessfulPayment = async (result: { orderId?: string; plan?: string; status?: string }) => {
    setStepState("SUCCESS");
    try {
      const id = result?.orderId || orderData?.orderId;
      if (id) await fetch(`/api/payment/verify?orderId=${encodeURIComponent(id)}`).catch(() => {});
    } catch {
      /* non-fatal */
    }
  };

  const openCashfreeCheckout = async (order: CheckoutOrderData) => {
    if (order.gateway === "CASHFREE" && order.paymentSessionId) {
      try {
        const res = await fetch("/api/payment/cashfree-verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: order.orderId }),
        });
        const data = await res.json();
        if (data.alreadyProcessed) {
          await completeSuccessfulPayment(data);
          return;
        }
      } catch {
        /* fall through to opening checkout */
      }

      try {
        const win = window as WindowWithCashfree;
        if (!win.Cashfree) {
          await new Promise<void>((resolve, reject) => {
            const script = document.createElement("script");
            script.src = "https://sdk.cashfree.com/js/v3/cashfree.js";
            script.onload = () => resolve();
            script.onerror = () => reject(new Error("Unable to load payment checkout."));
            document.body.appendChild(script);
          });
        }
        const CashfreeSDK = win.Cashfree;
        if (typeof CashfreeSDK !== "function") {
          throw new Error("Secure payment checkout is unavailable.");
        }
        const cashfree = new CashfreeSDK({
          mode: order.cashfreeMode === "PRODUCTION" ? "production" : "sandbox",
        });
        cashfree.checkout({
          paymentSessionId: order.paymentSessionId,
          redirectTarget: "_self",
          onCancel: () => {
            setErrorMessage("Payment was not completed.");
            setStepState("FAILED");
          },
          onFailure: () => {
            setErrorMessage("Payment could not be completed.");
            setStepState("FAILED");
          },
        });
      } catch (err: unknown) {
        console.error("Cashfree checkout could not be opened:", err);
        setErrorMessage(err instanceof Error ? err.message : "Unable to open secure payment checkout. Please try again.");
        setStepState("FAILED");
      }
      return;
    }

    if (
      order.gateway === "SANDBOX" &&
      process.env.NODE_ENV !== "production" &&
      order.sandboxPaymentId &&
      order.sandboxSignature
    ) {
      try {
        const res = await fetch("/api/payment/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orderId: order.orderId,
            gatewayPaymentId: order.sandboxPaymentId,
            gatewaySignature: order.sandboxSignature,
            idempotencyKey: `idemp_${order.sandboxPaymentId}`,
          }),
        });
        const data = await res.json();
        if (res.ok && data.success) {
          await completeSuccessfulPayment(data);
        } else {
          setErrorMessage(data.error || "Payment verification failed.");
          setStepState("FAILED");
        }
      } catch {
        setErrorMessage("Payment verification could not be completed.");
        setStepState("FAILED");
      }
      return;
    }

    setErrorMessage("Secure payment checkout is unavailable. Please try again later.");
    setStepState("FAILED");
  };

  const handleCheckStatus = async () => {
    setIsRefreshing(true);
    try {
      const res = await fetch("/api/subscription/me");
      const data = await res.json();
      if (data.plan === validPlan.id && data.status === "ACTIVE") {
        await completeSuccessfulPayment({ plan: data.plan, status: "ACTIVE" });
      } else {
        setErrorMessage("Payment verification is still processing. Please try again in a few moments.");
        setStepState("FAILED");
      }
    } catch {
      setErrorMessage("Network error while checking status.");
      setStepState("FAILED");
    } finally {
      setIsRefreshing(false);
    }
  };

  const submitting = stepState === "CREATING_ORDER" || stepState === "WAITING_GATEWAY" || stepState === "VERIFYING";

  // Stepper (progress rail) shown on every step.
  const stepper = (
    <ol className="flex items-center gap-2 sm:gap-3 flex-wrap">
      {STEP_ORDER.map((key, idx) => {
        const label = key === "plan" ? "Plan" : key === "personal" ? "Personal" : key === "method" ? "Payment" : "Confirm";
        const active = idx === stepIndex;
        const done = idx < stepIndex;
        return (
          <li key={key} className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => done && goToStep(key)}
              disabled={!done}
              className={`inline-flex items-center gap-2 text-[11px] font-mono font-bold uppercase tracking-wider transition-colors ${
                done
                  ? "text-teal-700 cursor-pointer"
                  : active
                  ? "text-zinc-900"
                  : "text-zinc-500"
              }`}
            >
              <span
                className={`h-6 w-6 rounded-full border flex items-center justify-center text-[10px] ${
                  done
                    ? "bg-teal-500 border-teal-500 text-white"
                    : active
                    ? "border-teal-600 text-teal-700"
                    : "border-zinc-300 text-zinc-500"
                }`}
              >
                {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : idx + 1}
              </span>
              <span className="hidden sm:inline">{label}</span>
            </button>
            {idx < STEP_ORDER.length - 1 && (
              <span className="h-px w-5 sm:w-8 bg-zinc-200" />
            )}
          </li>
        );
      })}
    </ol>
  );

  return renderShell(
    <main className="min-h-full bg-white text-zinc-900 font-sans antialiased selection:bg-teal-600 selection:text-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        {/* Stepper */}
        <div className="mb-8 flex justify-center">{stepper}</div>

        {/* ============ STEP 1: PLAN DETAILS ============ */}
        {step === "plan" && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 items-start">
            <section className="bg-white border border-zinc-200 rounded-3xl p-6 sm:p-8 space-y-5">
              <div className="flex items-center gap-2.5">
                <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-teal-50 text-teal-700 border border-teal-200">
                  {validPlan.badge}
                </span>
              </div>

              <div>
                <h1 className="text-2xl sm:text-3xl font-bold font-serif text-zinc-900 tracking-tight">
                  {validPlan.name}
                </h1>
                <p className="text-sm text-zinc-600 mt-1.5 leading-relaxed">
                  {validPlan.description}
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 flex items-baseline justify-between flex-wrap gap-2">
                <div>
                  <span className="text-3xl font-black font-mono text-zinc-900">
                    ₹{validPlan.price.toLocaleString("en-IN")}
                  </span>
                  <span className="text-xs font-mono text-zinc-600 ml-2">/ {validPlan.billingPeriod}</span>
                </div>
              </div>

              <div>
                <span className="text-xs font-mono text-zinc-600 block uppercase font-bold mb-3">
                  Included Benefits
                </span>
                <ul className="space-y-2">
                  {validPlan.features.map((feat, idx) => (
                    <li key={idx} className="flex items-center gap-2.5 text-sm text-zinc-700">
                      <CheckCircle2 className="h-4 w-4 text-teal-700 shrink-0" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            <section className="bg-white border border-zinc-200 rounded-3xl p-6 sm:p-8 space-y-5">
              <h2 className="text-base font-bold font-serif text-zinc-900 tracking-tight">Review Your Plan</h2>
              <div className="space-y-3">
                <div className="flex justify-between items-center border-b border-zinc-200 pb-3">
                  <span className="text-xs text-zinc-600 font-mono">Plan</span>
                  <span className="text-sm font-semibold text-zinc-900">{validPlan.name}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-200 pb-3">
                  <span className="text-xs text-zinc-600 font-mono">Duration</span>
                  <span className="text-sm text-zinc-800">{validPlan.billingPeriod}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-200 pb-3">
                  <span className="text-xs text-zinc-600 font-mono">AI Credits</span>
                  <span className="text-sm text-teal-700 font-mono">+{validPlan.aiCreditsPerMonth.toLocaleString()}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-200 pb-3">
                  <span className="text-xs text-zinc-600 font-mono">Plan Price</span>
                  <span className="text-sm font-mono text-zinc-900">₹{validPlan.price.toLocaleString("en-IN")}</span>
                </div>
                <div className="flex justify-between items-center border-b border-zinc-200 pb-3">
                  <span className="text-xs text-zinc-600 font-mono">Taxes</span>
                  <span className="text-sm text-zinc-700">Included</span>
                </div>
                <div className="flex justify-between items-center pt-1">
                  <span className="text-sm font-bold text-zinc-900">Total</span>
                  <span className="text-2xl font-black font-mono text-teal-700">
                    ₹{validPlan.price.toLocaleString("en-IN")}
                  </span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => goToStep("personal")}
                className="w-full py-3.5 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm transition-all shadow-lg shadow-teal-600/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                Continue <ChevronRight className="h-4 w-4" />
              </button>
            </section>
          </div>
        )}

        {/* ============ STEP 2: PERSONAL DETAILS ============ */}
        {step === "personal" && (
          <div className="max-w-2xl mx-auto">
            <div className="bg-white border border-zinc-200 rounded-3xl p-6 sm:p-8 space-y-6">
              <div>
                <h1 className="text-2xl font-bold font-serif text-zinc-900 tracking-tight">Personal Details</h1>
                <p className="text-sm text-zinc-600 mt-1.5">
                  These details bind your purchase to your account and appear on the invoice.
                </p>
              </div>

              {errorMessage && (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 flex items-center gap-2 font-mono">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              <div className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-mono text-zinc-700 font-semibold flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-teal-700" />
                    <span>Login Email</span>
                  </label>
                  <input
                    type="email"
                    value={draft.email}
                    onChange={(e) => setDraft((p) => ({ ...p, email: e.target.value }))}
                    className="w-full bg-white border border-zinc-300 focus:border-teal-500 rounded-xl px-3.5 py-2.5 text-xs text-zinc-900 font-mono focus:outline-none transition-colors"
                    placeholder="sarah@example.com"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono text-zinc-700 font-semibold flex items-center gap-1.5">
                    <User className="h-3.5 w-3.5 text-teal-700" />
                    <span>Full Name (for Tax Invoice)</span>
                  </label>
                  <input
                    type="text"
                    value={draft.name}
                    onChange={(e) => setDraft((p) => ({ ...p, name: e.target.value }))}
                    className="w-full bg-white border border-zinc-300 focus:border-teal-500 rounded-xl px-3.5 py-2.5 text-xs text-zinc-900 focus:outline-none transition-colors"
                    placeholder="Enter your full name"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-mono text-zinc-700 font-semibold flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 text-teal-700" />
                    <span>Mobile / WhatsApp Number</span>
                  </label>
                  <input
                    type="text"
                    value={draft.phone}
                    onChange={(e) => {
                      const value = e.currentTarget.value;
                      if (!/^\d*$/.test(value)) {
                        setHasInvalidPhoneInput(true);
                        setPhoneError("Use digits only, without +91 or another country code.");
                        return;
                      }
                      if (value.length > 10) {
                        setPhoneError("Enter exactly 10 digits without a country code.");
                        return;
                      }
                      if (!value) {
                        setHasInvalidPhoneInput(false);
                        setPhoneError(null);
                      } else if (!hasInvalidPhoneInput) {
                        setPhoneError(null);
                      }
                      setDraft((p) => ({ ...p, phone: value }));
                    }}
                    onPaste={(e) => {
                      const pasted = e.clipboardData.getData("text");
                      if (!/^\d{10}$/.test(pasted)) {
                        e.preventDefault();
                        setHasInvalidPhoneInput(true);
                        setPhoneError("Paste exactly 10 digits without spaces or a country code.");
                        return;
                      }
                      e.preventDefault();
                      setHasInvalidPhoneInput(false);
                      setDraft((p) => ({ ...p, phone: pasted }));
                      setPhoneError(null);
                    }}
                    inputMode="numeric"
                    autoComplete="tel-national"
                    pattern="[0-9]{10}"
                    minLength={10}
                    maxLength={10}
                    className="w-full bg-white border border-zinc-300 focus:border-teal-500 rounded-xl px-3.5 py-2.5 text-xs text-zinc-900 font-mono focus:outline-none transition-colors"
                    placeholder="Enter 10-digit mobile number"
                    required
                  />
                  {phoneError && <p className="text-xs text-red-700">{phoneError}</p>}
                </div>
              </div>

              {/* Account security information */}
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-2.5">
                <div className="flex items-center gap-2 text-amber-700 font-semibold font-mono text-[11px]">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>Account Security</span>
                </div>
                <ul className="space-y-1.5 text-xs text-zinc-700">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                    <span>This email is your login identity for MakeMistakes.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                    <span>Your purchase is permanently bound to this account.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                    <span>Never share your OTP or payment details with anyone.</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="h-3.5 w-3.5 text-amber-700 shrink-0 mt-0.5" />
                    <span>Payment confirmation is sent to this email and your mobile number.</span>
                  </li>
                </ul>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => goToStep("plan")}
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-medium text-xs transition-colors cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" /> Back
                </button>
                <button
                  type="button"
                  onClick={continueFromPersonal}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm transition-all shadow-lg shadow-teal-600/20 cursor-pointer"
                >
                  Continue <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ============ STEP 3: SELECT PAYMENT METHOD ============ */}
        {step === "method" && (
          <div className="max-w-2xl mx-auto">
            <div className="bg-white border border-zinc-200 rounded-3xl p-6 sm:p-8 space-y-6">
              <div>
                <h1 className="text-2xl font-bold font-serif text-zinc-900 tracking-tight">Select Payment Method</h1>
                <p className="text-sm text-zinc-600 mt-1.5">
                  Choose how you want to pay for the {validPlan.name}.
                </p>
              </div>

              <div className="space-y-3">
                {PAYMENT_METHODS.map((m) => {
                  const selected = draft.method === m.id;
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setDraft((p) => ({ ...p, method: m.id }))}
                      className={`w-full flex items-center gap-4 p-4 rounded-2xl border text-left transition-all cursor-pointer ${
                        selected
                          ? "border-teal-500 bg-teal-50 ring-1 ring-teal-500/40"
                          : "border-zinc-200 bg-white hover:border-zinc-300"
                      }`}
                    >
                      <span
                        className={`h-10 w-10 rounded-xl flex items-center justify-center shrink-0 ${
                          selected ? "bg-teal-100 text-teal-700" : "bg-zinc-100 text-zinc-600"
                        }`}
                      >
                        {m.icon}
                      </span>
                      <span className="flex-1">
                        <span className="block text-sm font-semibold text-zinc-900">{m.label}</span>
                        <span className="block text-xs text-zinc-600 mt-0.5">{m.description}</span>
                      </span>
                      <span
                        className={`h-5 w-5 rounded-full border-2 flex items-center justify-center ${
                          selected ? "border-teal-600" : "border-zinc-300"
                        }`}
                      >
                        {selected && <span className="h-2.5 w-2.5 rounded-full bg-teal-400" />}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Total payable */}
              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 flex items-center justify-between">
                <span className="text-sm font-bold text-zinc-900">Total Payable</span>
                <span className="text-2xl font-black font-mono text-teal-700">
                  ₹{validPlan.price.toLocaleString("en-IN")}
                </span>
              </div>

              <div className="flex items-center justify-between gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => goToStep("personal")}
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-medium text-xs transition-colors cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" /> Back
                </button>
                <button
                  type="button"
                  onClick={() => goToStep("confirm")}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm transition-all shadow-lg shadow-teal-600/20 cursor-pointer"
                >
                  Continue <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ============ STEP 4: SECURE CHECKOUT CONFIRMATION ============ */}
        {step === "confirm" && (
          <div className="max-w-2xl mx-auto">
            <div className="bg-white border border-zinc-200 rounded-3xl p-6 sm:p-8 space-y-6">
              <div>
                <h1 className="text-2xl font-bold font-serif text-zinc-900 tracking-tight">Secure Checkout Confirmation</h1>
                <p className="text-sm text-zinc-600 mt-1.5">
                  Confirm the details below, then proceed to Cashfree&apos;s hosted payment page.
                </p>
              </div>

              {errorMessage && (stepState === "REVIEW" || stepState === "FAILED") && (
                <div className="p-3.5 bg-red-50 border border-red-200 rounded-2xl text-xs text-red-700 flex items-center gap-2 font-mono">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{errorMessage}</span>
                </div>
              )}

              {/* Selected plan & amount */}
              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 space-y-3">
                <div className="flex justify-between items-center">
                  <span className="text-xs text-zinc-600 font-mono">Plan</span>
                  <span className="text-sm font-semibold text-zinc-900">{validPlan.name}</span>
                </div>
                <div className="flex justify-between items-center">
                  <span className="text-xs text-zinc-600 font-mono">Duration</span>
                  <span className="text-sm text-zinc-800">{validPlan.billingPeriod}</span>
                </div>
                {appliedPromo && (
                  <div className="flex justify-between items-center text-emerald-700">
                    <span className="text-xs font-mono">
                      Promo ({appliedPromo.code}{appliedPromo.label ? ` · ${appliedPromo.label}` : ""})
                    </span>
                    <span className="text-sm font-mono font-semibold">
                      -₹{Math.round(appliedPromo.discountInPaise / 100).toLocaleString("en-IN")}
                    </span>
                  </div>
                )}
                <div className="flex justify-between items-center pt-1 border-t border-zinc-200/70">
                  <span className="text-xs text-zinc-600 font-mono">Payable Amount</span>
                  <span className="text-xl font-black font-mono text-teal-700">
                    ₹{(appliedPromo
                      ? Math.round(appliedPromo.finalAmountInPaise / 100)
                      : validPlan.price
                    ).toLocaleString("en-IN")}
                  </span>
                </div>
              </div>

              {/* Promo Code */}
              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 space-y-2.5">
                <label className="block text-[11px] font-mono text-zinc-600 uppercase font-semibold">
                  Have a promo code?
                </label>
                {appliedPromo ? (
                  <div className="flex items-center justify-between bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2 text-xs">
                    <span className="font-mono font-semibold text-emerald-800">
                      {appliedPromo.code} applied ({appliedPromo.label || "Discount"})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setAppliedPromo(null);
                        setPromoInput("");
                        setPromoError(null);
                      }}
                      className="text-xs font-mono text-zinc-600 hover:text-zinc-900 underline cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={promoInput}
                      onChange={(e) => {
                        setPromoInput(e.target.value.toUpperCase());
                        if (promoError) setPromoError(null);
                      }}
                      placeholder="Enter promo code"
                      className="flex-1 rounded-xl border border-zinc-300 bg-white px-3 py-2 text-xs font-mono uppercase text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-teal-600"
                    />
                    <button
                      type="button"
                      disabled={promoLoading || !promoInput.trim()}
                      onClick={async () => {
                        setPromoLoading(true);
                        setPromoError(null);
                        try {
                          const res = await fetch("/api/payment/validate-promo", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              planId: validPlan.id,
                              code: promoInput.trim(),
                            }),
                          });
                          const data = await res.json();
                          if (!res.ok || !data.success) {
                            setPromoError(data.message || "Invalid promo code.");
                          } else {
                            setAppliedPromo({
                              code: data.code,
                              discountInPaise: data.discountInPaise,
                              finalAmountInPaise: data.finalAmountInPaise,
                              label: data.label,
                            });
                          }
                        } catch {
                          setPromoError("Unable to validate promo code.");
                        } finally {
                          setPromoLoading(false);
                        }
                      }}
                      className="px-4 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 disabled:opacity-50 text-white text-xs font-mono font-semibold transition-colors cursor-pointer"
                    >
                      {promoLoading ? "Checking..." : "Apply"}
                    </button>
                  </div>
                )}
                {promoError && (
                  <p className="text-[11px] font-mono text-red-600">{promoError}</p>
                )}
              </div>

              {/* Confirmed account details */}
              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 space-y-2.5">
                <div className="flex items-center gap-2 text-teal-700 font-semibold font-mono text-[11px]">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>Confirmed Account Details</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-zinc-700">
                  <Mail className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                  <span className="font-mono text-zinc-800 truncate">{draft.email}</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-zinc-700">
                  <User className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                  <span>{draft.name}</span>
                </div>
                <div className="flex items-center gap-2 text-xs text-zinc-700">
                  <Phone className="h-3.5 w-3.5 text-zinc-500 shrink-0" />
                  <span className="font-mono">{draft.phone}</span>
                </div>
              </div>

              {/* Payment method */}
              <div className="p-4 rounded-2xl bg-zinc-50 border border-zinc-200 flex items-center gap-3">
                <span className="h-9 w-9 rounded-xl bg-zinc-100 text-zinc-600 flex items-center justify-center">
                  {PAYMENT_METHODS.find((m) => m.id === draft.method)?.icon}
                </span>
                <div>
                  <span className="block text-xs text-zinc-600 font-mono uppercase font-bold">Payment Method</span>
                  <span className="block text-sm font-semibold text-zinc-900">
                    {PAYMENT_METHODS.find((m) => m.id === draft.method)?.label}
                  </span>
                </div>
              </div>

              {/* Cashfree info */}
              <div className="p-4 rounded-2xl bg-teal-50 border border-teal-200 space-y-2">
                <div className="flex items-center gap-2 text-teal-700 font-semibold font-mono text-[11px]">
                  <ShieldCheck className="h-4 w-4 shrink-0" />
                  <span>Payment Secured by Cashfree</span>
                </div>
                <p className="text-xs text-zinc-700 leading-relaxed">
                  You will be redirected to Cashfree&apos;s hosted checkout to complete your payment securely. Your
                  subscription is activated only after successful verification.
                </p>
              </div>

              {/* Open Cashfree / final action */}
              <button
                type="button"
                onClick={createOrder}
                disabled={submitting}
                className="w-full py-3.5 rounded-2xl bg-teal-700 hover:bg-teal-800 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold text-sm transition-all shadow-lg shadow-teal-600/20 flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>{stepState === "CREATING_ORDER" ? "Setting up order…" : "Opening secure checkout…"}</span>
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" />
                    <span>Open Cashfree Checkout</span>
                  </>
                )}
              </button>

              {stepState === "DELAYED" && (
                <button
                  type="button"
                  onClick={handleCheckStatus}
                  disabled={isRefreshing}
                  className="w-full py-3 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-medium text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
                  <span>Refresh Status</span>
                </button>
              )}

              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => goToStep("method")}
                  className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-zinc-100 hover:bg-zinc-200 text-zinc-800 font-medium text-xs transition-colors cursor-pointer"
                >
                  <ChevronLeft className="h-4 w-4" /> Back
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ============ SUCCESS STATE ============ */}
        {stepState === "SUCCESS" && (
          <div className="max-w-2xl mx-auto">
            <div className="bg-white border border-zinc-200 rounded-3xl p-6 sm:p-8 space-y-6 text-center">
              <div className="w-16 h-16 rounded-full bg-teal-50 border border-teal-200 text-teal-700 flex items-center justify-center mx-auto">
                <Sparkles className="h-8 w-8" />
              </div>
              <div>
                <span className="text-[10px] font-mono text-teal-700 bg-teal-50 px-2.5 py-0.5 rounded-full uppercase font-bold tracking-wider">
                  PAYMENT CONFIRMED & ACTIVE
                </span>
                <h3 className="text-2xl font-bold font-serif text-zinc-900 mt-3">
                  Welcome to {validPlan.name}!
                </h3>
                <p className="text-sm text-zinc-600 mt-2 leading-relaxed">
                  Your account is upgraded. Socratic Nova AI architectural mentoring and concurrency testing are unlocked.
                </p>
              </div>
              <button
                type="button"
                onClick={() => router.push("/dashboard")}
                className="w-full py-3.5 rounded-2xl bg-teal-700 hover:bg-teal-800 text-white font-semibold text-sm transition-all shadow-lg shadow-teal-600/20 cursor-pointer"
              >
                Launch MakeMistakes OS →
              </button>
            </div>
          </div>
        )}

        {stepState !== "SUCCESS" && (
          <p className="text-center text-[11px] text-zinc-600 font-mono mt-8">
            Payments are securely processed by Cashfree. MakeMistakes activates your subscription only after successful verification.
          </p>
        )}
      </div>
    </main>
  );
}

export default function PlanCheckoutPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#FAF9F5] p-8 text-zinc-600 font-sans text-xs">Loading checkout…</div>}>
      <CheckoutContent />
    </Suspense>
  );
}

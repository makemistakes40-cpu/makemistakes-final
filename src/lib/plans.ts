export type PlanTier = "FREE" | "BUILDER" | "PRO" | "MAX";

export interface PlanConfig {
  id: PlanTier;
  name: string;
  badge: string;
  description: string;
  price: number; // in INR
  amountInPaise: number; // 1 INR = 100 paise
  currency: "INR";
  billingPeriod: string;
  accessMonths: number;
  /**
   * Legacy field retained for schema compatibility. Daily credit limits were
   * removed from the finalized AI credit architecture — the entire monthly
   * allowance is allocated upfront and consumption is only capped by the
   * subscription balance. Always 0; never used to gate generation.
   */
  dailyAllocation: number;
  /** How the AI is paid for behind the scenes. Students see questions instead: see planQuestions. */
  aiCreditsPerMonth: number;
  /** Practice interviews with Nova in 30 days. */
  interviewsPerMonth: number;
  highlighted?: boolean;
  features: string[];
}

export const PLANS: Record<PlanTier, PlanConfig> = {
  FREE: {
    id: "FREE",
    name: "Free",
    badge: "Start here",
    description: "Build two real products and see how it works.",
    price: 0,
    amountInPaise: 0,
    currency: "INR",
    billingPeriod: "lifetime",
    accessMonths: 0,
    dailyAllocation: 0,
    aiCreditsPerMonth: 16000,
    interviewsPerMonth: 0,
    features: [
      "Two product problems, the same for every free student",
      "All 14 roles, with a review of your work in each",
      "About 40 questions to Nova in total",
      "A product file for interviews and a public portfolio page",
    ],
  },
  BUILDER: {
    id: "BUILDER",
    name: "Builder",
    badge: "One month",
    description: "Choose your own problems and practise for interviews.",
    price: 499,
    amountInPaise: 49900,
    currency: "INR",
    billingPeriod: "30 days",
    accessMonths: 1,
    dailyAllocation: 0,
    aiCreditsPerMonth: 45000,
    interviewsPerMonth: 5,
    highlighted: true,
    features: [
      "Everything in Free",
      "Every problem: more than 90, in 8 domains",
      "5 practice interviews about your own products",
      "About 110 questions to Nova",
    ],
  },
  PRO: {
    id: "PRO",
    name: "Pro",
    badge: "Lowest price a month",
    description: "Four months, enough for a whole semester.",
    price: 1499,
    amountInPaise: 149900,
    currency: "INR",
    billingPeriod: "4 months",
    accessMonths: 4,
    dailyAllocation: 0,
    aiCreditsPerMonth: 60000,
    interviewsPerMonth: 15,
    features: [
      "Everything in Builder, for four months",
      "15 practice interviews each month",
      "About 150 questions to Nova each month",
    ],
  },
  MAX: {
    // Legacy alias to PRO
    id: "MAX",
    name: "Pro (earlier plan)",
    badge: "Best value",
    description: "An earlier name for Pro.",
    price: 1499,
    amountInPaise: 149900,
    currency: "INR",
    billingPeriod: "4 months",
    accessMonths: 4,
    dailyAllocation: 0,
    aiCreditsPerMonth: 60000,
    interviewsPerMonth: 15,
    features: [
      "Everything in Pro",
    ],
  },
};

/**
 * A question to Nova costs about 315 credits on average (33 real questions in
 * December 2026, the longest 491). Rounded up, so we promise too little rather than too much.
 */
export const CREDITS_PER_QUESTION = 400;

/** The number of questions to advertise for a plan, rounded down to tens. */
export function planQuestions(plan: PlanConfig): number {
  return Math.floor(plan.aiCreditsPerMonth / CREDITS_PER_QUESTION / 10) * 10;
}

/** What a student gets, in their own terms. The landing, pricing and billing pages all show this. */
export function planFacts(plan: PlanConfig) {
  const paid = plan.price > 0;
  const each = plan.accessMonths > 1 ? " each month" : "";
  return {
    "Problems you can choose": paid ? "More than 90, in 8 domains" : "2, set by us",
    "Practice interviews with Nova": plan.interviewsPerMonth ? `${plan.interviewsPerMonth}${each}` : "None",
    "Questions to Nova": `About ${planQuestions(plan)}${paid ? each : " in total"}`,
    "Highest level you can reach": paid ? "Top Builder, with 15 products" : "Startup Ready, with 2 products",
  };
}

/** About how many questions a credit balance is good for. From 100 up it is rounded down to tens, as in the plans. */
export function creditsToQuestions(credits: number): number {
  if (credits <= 0) return 0;
  const count = Math.max(1, Math.floor(credits / CREDITS_PER_QUESTION));
  return count >= 100 ? Math.floor(count / 10) * 10 : count;
}

export interface TopUpPackage {
  id: string;
  name: string;
  credits: number;
  priceInr: number;
  amountInPaise: number;
  description: string;
}

/**
 * Planned credit top-up packages. There is no purchase flow for these yet, so
 * do not advertise them until one exists. Intended for ALL account types (Free,
 * Builder, Pro). Purchased credits are stored separately from subscription
 * credits and survive subscription renewals / monthly resets.
 */
export const TOPUP_PACKAGES: TopUpPackage[] = [
  {
    id: "QUICK_BOOST",
    name: "Quick Boost",
    credits: 2500,
    priceInr: 49,
    amountInPaise: 4900,
    description: "2,500 AI credits for a quick building session.",
  },
  {
    id: "CONTINUE_BUILDING",
    name: "Continue Building",
    credits: 6000,
    priceInr: 99,
    amountInPaise: 9900,
    description: "6,000 AI credits to keep your momentum going.",
  },
  {
    id: "PROJECT_BOOSTER",
    name: "Project Booster",
    credits: 15000,
    priceInr: 199,
    amountInPaise: 19900,
    description: "15,000 AI credits for intensive project sessions.",
  },
];

export function getTopUpPackage(packageId: string): TopUpPackage | null {
  return TOPUP_PACKAGES.find((p) => p.id === packageId) || null;
}

export function getPlanConfig(plan: string): PlanConfig | null {
  const normalized = (plan || "").toString().trim().toUpperCase() as PlanTier;
  return PLANS[normalized] || null;
}

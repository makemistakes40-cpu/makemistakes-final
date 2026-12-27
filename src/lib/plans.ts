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
  aiCreditsPerMonth: number;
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
    features: [
      "Two product problems, the same for every free student",
      "All seven steps and all 14 roles, with a review of your work in each",
      "16,000 AI credits, once, for questions to your mentor",
      "A product file to show in interviews",
      "A public portfolio page you can share",
    ],
  },
  BUILDER: {
    id: "BUILDER",
    name: "Builder",
    badge: "Most popular",
    description: "For students who want to build more than two products.",
    price: 499,
    amountInPaise: 49900,
    currency: "INR",
    billingPeriod: "30 days",
    accessMonths: 1,
    dailyAllocation: 0,
    aiCreditsPerMonth: 45000,
    highlighted: true,
    features: [
      "Everything in Free",
      "Every product problem",
      "45,000 AI credits each month",
      "A stronger AI mentor than Free",
    ],
  },
  PRO: {
    id: "PRO",
    name: "Pro",
    badge: "Best value",
    description: "Four months of building, at a lower price per month.",
    price: 1499,
    amountInPaise: 149900,
    currency: "INR",
    billingPeriod: "4 months",
    accessMonths: 4,
    dailyAllocation: 0,
    aiCreditsPerMonth: 60000,
    features: [
      "Everything in Builder",
      "60,000 AI credits each month, for four months",
      "The strongest AI mentor for difficult questions",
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
    features: [
      "Everything in Pro",
      "60,000 AI credits each month",
    ],
  },
};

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

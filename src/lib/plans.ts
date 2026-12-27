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
    name: "Free Trial Tier",
    badge: "Community",
    description: "Full access to foundational engineering challenges and Socratic mentor sandbox.",
    price: 0,
    amountInPaise: 0,
    currency: "INR",
    billingPeriod: "lifetime",
    accessMonths: 0,
    dailyAllocation: 0,
    aiCreditsPerMonth: 16000,
    features: [
      "Two product problems, the same for every free student",
      "Full access to all 8 Product Journey phases",
      "16,000 one-time AI credits",
      "No daily credit limits",
      "Standard test concurrency runner",
      "Public Proof-of-Work portfolio generation",
      "GitHub repository export",
      "Community leaderboard ranking",
    ],
  },
  BUILDER: {
    id: "BUILDER",
    name: "Builder Tier",
    badge: "Most Popular",
    description: "For serious student engineers aiming for top-tier startup roles.",
    price: 499,
    amountInPaise: 49900,
    currency: "INR",
    billingPeriod: "30 days",
    accessMonths: 1,
    dailyAllocation: 0,
    aiCreditsPerMonth: 45000,
    highlighted: true,
    features: [
      "Everything in Free Community Tier",
      "Every product problem unlocked",
      "45,000 AI credits / month",
      "No daily credit limits",
      "Credits renew each subscription cycle",
      "In-depth Socratic Nova AI architectural code reviews",
      "Balanced AI models with code generation and debugging",
      "Verified recruiter showcase & telemetry benchmark",
      "Custom portfolio domain linking",
      "Priority customer & technical support",
    ],
  },
  PRO: {
    id: "PRO",
    name: "Pro Tier",
    badge: "Elite",
    description: "Full unconstrained power for founders and senior engineering candidates.",
    price: 1499,
    amountInPaise: 149900,
    currency: "INR",
    billingPeriod: "4 months",
    accessMonths: 4,
    dailyAllocation: 0,
    aiCreditsPerMonth: 60000,
    features: [
      "Everything in Builder Tier",
      "60,000 AI credits / month",
      "No daily credit limits",
      "Fresh monthly allocation across all four months",
      "Priority access to reasoning AI models",
      "Complex reasoning & advanced product validation",
      "Direct recruiter introductions & hiring pipeline routing",
      "Automated recruiter-certified Proof-of-Work badges",
      "Early access to new production mission tracks",
    ],
  },
  MAX: {
    // Legacy alias to PRO
    id: "MAX",
    name: "Max Founder Tier (Legacy)",
    badge: "Elite",
    description: "Legacy tier mapped to Pro capabilities.",
    price: 1499,
    amountInPaise: 149900,
    currency: "INR",
    billingPeriod: "4 months",
    accessMonths: 4,
    dailyAllocation: 0,
    aiCreditsPerMonth: 60000,
    features: [
      "Full Pro tier entitlements",
      "60,000 AI credits / month",
      "No daily credit limits",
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

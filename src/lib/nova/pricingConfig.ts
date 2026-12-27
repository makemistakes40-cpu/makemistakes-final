import type { Db } from "mongodb";

export interface ModelPricing {
  provider: string;
  model: string;
  inputPer1MTokensUsd: number;
  outputPer1MTokensUsd: number;
  cachedPer1MTokensUsd?: number;
  reasoningPer1MTokensUsd?: number;
  perImageUsd?: number;
}

export interface TierAllocationConfig {
  dailyAllocation: number;
  monthlyAllocation: number;
  monthlyPriceInr: number;
  rollingWindowHours: number;
  allowRollover: boolean;
}

export interface NovaPricingConfig {
  version: string;
  isCurrent: boolean;
  creditValueInr: number; // e.g. 0.01 INR per credit
  pricingMultiplier: number; // default 1.0 (configurable)
  usdToInrRate: number; // e.g. 84.5
  targetAiExpenditureRatio: number; // 0.20 (20% of net receipts)
  tierAllocations: {
    FREE: TierAllocationConfig;
    BUILDER: TierAllocationConfig;
    PRO: TierAllocationConfig;
  };
  models: Record<string, ModelPricing>;
  emergencyDisabledProviders: string[];
  updatedAt: Date;
  updatedBy?: string;
}

export const DEFAULT_PRICING_CONFIG: NovaPricingConfig = {
  version: "v1.0.0",
  isCurrent: true,
  creditValueInr: 0.01, // 1 Nova credit = ₹0.01 of provider expenditure
  pricingMultiplier: 1.0,
  usdToInrRate: 84.5,
  targetAiExpenditureRatio: 0.2, // 20% target
  tierAllocations: {
    FREE: {
      dailyAllocation: 0, // daily limits removed — entire allowance allocated upfront
      monthlyAllocation: 16000, // one-time free grant
      monthlyPriceInr: 0,
      rollingWindowHours: 0,
      allowRollover: false,
    },
    BUILDER: {
      dailyAllocation: 0,
      monthlyAllocation: 45000,
      monthlyPriceInr: 499,
      rollingWindowHours: 0,
      allowRollover: false,
    },
    PRO: {
      dailyAllocation: 0,
      monthlyAllocation: 60000,
      monthlyPriceInr: 1499,
      rollingWindowHours: 0,
      allowRollover: false,
    },
  },
  models: {
    "gemini-2.5-flash": {
      provider: "gemini",
      model: "gemini-2.5-flash",
      inputPer1MTokensUsd: 0.075,
      outputPer1MTokensUsd: 0.3,
      cachedPer1MTokensUsd: 0.01875,
    },
    "qwen/qwen3.6-27b": {
      provider: "groq",
      model: "qwen/qwen3.6-27b",
      inputPer1MTokensUsd: 0.2,
      outputPer1MTokensUsd: 0.2,
    },
    "gpt-4o-mini": {
      provider: "openai",
      model: "gpt-4o-mini",
      inputPer1MTokensUsd: 0.15,
      outputPer1MTokensUsd: 0.6,
      cachedPer1MTokensUsd: 0.075,
    },
    "openrouter/auto": {
      provider: "openrouter",
      model: "openrouter/auto",
      inputPer1MTokensUsd: 0.5,
      outputPer1MTokensUsd: 1.5,
    },
  },
  emergencyDisabledProviders: [],
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

export function parseSemver(version: string): [number, number, number] {
  const [major = 1, minor = 0, patch = 0] = String(version || "")
    .replace(/^v/, "")
    .split(".")
    .map((n) => Number(n) || 0);
  return [major, minor, patch];
}

/**
 * Compares two version strings ("v1.2.3").
 * Returns positive if a > b, negative if a < b, zero if equal.
 */
export function compareVersions(a: string, b: string): number {
  const av = parseSemver(a);
  const bv = parseSemver(b);
  for (let i = 0; i < 3; i++) {
    if (av[i] !== bv[i]) return av[i] - bv[i];
  }
  return 0;
}

/**
 * Merges a stored pricing document over DEFAULT_PRICING_CONFIG so partial documents
 * are never structurally broken. Used by the read path and by pricing updates.
 */
export function mergePricingDoc(doc: NovaPricingConfig): NovaPricingConfig {
  return {
    ...DEFAULT_PRICING_CONFIG,
    ...doc,
    tierAllocations: {
      ...DEFAULT_PRICING_CONFIG.tierAllocations,
      ...(doc.tierAllocations || {}),
    },
    models: {
      ...DEFAULT_PRICING_CONFIG.models,
      ...(doc.models || {}),
    },
  };
}

/**
 * Deterministically selects the active pricing document from a set of "current" docs.
 * When multiple current docs exist (a data-integrity violation), we select the highest
 * version so behavior is predictable while the condition is surfaced via logging.
 */
export function selectCurrentPricingDoc(currentDocs: NovaPricingConfig[]): NovaPricingConfig | null {
  if (!currentDocs || currentDocs.length === 0) return null;
  if (currentDocs.length === 1) return currentDocs[0];
  return [...currentDocs].sort((a, b) => compareVersions(b.version, a.version))[0];
}

let cachedConfig: NovaPricingConfig | null = null;
let lastCacheFetchTime = 0;
const CACHE_TTL_MS = 60_000; // 1 minute in-memory cache

export async function getEffectivePricingConfig(db?: Db | null): Promise<NovaPricingConfig> {
  const now = Date.now();
  if (cachedConfig && now - lastCacheFetchTime < CACHE_TTL_MS) {
    return cachedConfig;
  }

  if (db) {
    try {
      const currentDocs = await db
        .collection<NovaPricingConfig>("nova_pricing_config")
        .find({ isCurrent: true })
        .toArray();

      if (currentDocs.length === 0) {
        console.warn(
          "[nova-pricing] PRODUCTION WARNING: no current pricing config document found in " +
            "nova_pricing_config. Falling back to DEFAULT_PRICING_CONFIG."
        );
      } else if (currentDocs.length > 1) {
        console.error(
          `[nova-pricing] PRODUCTION ERROR: ${currentDocs.length} current pricing config documents ` +
            "detected (expected exactly 1). Selecting the highest-version document; please reconcile.",
          { versions: currentDocs.map((d) => d.version) }
        );
      }

      const doc = selectCurrentPricingDoc(currentDocs);
      if (doc) {
        cachedConfig = mergePricingDoc(doc);
        lastCacheFetchTime = now;
        return cachedConfig;
      }
    } catch (err) {
      // In-memory fallback if collection or DB error (development fallback preserved)
      console.warn(
        "[nova-pricing] Failed to read pricing config; falling back to DEFAULT_PRICING_CONFIG.",
        err
      );
    }
  }

  cachedConfig = DEFAULT_PRICING_CONFIG;
  lastCacheFetchTime = now;
  return cachedConfig;
}

export function clearPricingConfigCache(): void {
  cachedConfig = null;
  lastCacheFetchTime = 0;
}

export interface TokenUsageCounts {
  inputTokens: number;
  outputTokens: number;
  cachedTokens?: number;
  reasoningTokens?: number;
}

export interface CostAndCreditResult {
  actualCostUsd: number;
  actualCostInr: number;
  creditsCharged: number;
  pricingConfigVersion: string;
  usdToInrRate: number;
  pricingMultiplier: number;
  creditValueInr: number;
}

/**
 * Finalized credit-metering formula: 1 AI Credit = 10 raw LLM tokens.
 *   creditsCharged = Math.ceil(totalTokens / 10)
 * Total tokens = provider-reported prompt (input) + completion (output) + cached
 * tokens. The provider response is the source of truth; credits are never
 * estimated from character counts. The USD/INR cost model is still recorded
 * separately for expenditure tracking (`calculateActualCostAndCredits`), but it
 * does NOT drive the credit charge.
 */
export function calculateCreditsFromTokens(tokens: TokenUsageCounts): number {
  const totalTokens =
    (tokens.inputTokens || 0) +
    (tokens.outputTokens || 0) +
    (tokens.cachedTokens || 0);
  return Math.max(1, Math.ceil(totalTokens / 10));
}

/**
 * Calculates provider expenditure (USD/INR) for tracking. This is separate from
 * the credit charge and no longer determines creditsCharged.
 * Formula:
 * C = Sum of (token quantity * applicable price per token) converted to INR.
 */
export function calculateActualCostAndCredits(
  provider: string,
  model: string,
  tokens: TokenUsageCounts,
  config: NovaPricingConfig = DEFAULT_PRICING_CONFIG
): CostAndCreditResult {
  const modelKey = model.toLowerCase();
  const pricing =
    config.models[model] ||
    config.models[modelKey] ||
    Object.values(config.models).find(
      (m) => m.model.toLowerCase() === modelKey || m.provider.toLowerCase() === provider.toLowerCase()
    ) || {
      provider,
      model,
      inputPer1MTokensUsd: 0.15,
      outputPer1MTokensUsd: 0.6,
      cachedPer1MTokensUsd: 0.05,
      reasoningPer1MTokensUsd: 0.6,
    };

  const inputCostUsd = ((tokens.inputTokens || 0) / 1_000_000) * pricing.inputPer1MTokensUsd;
  const outputCostUsd = ((tokens.outputTokens || 0) / 1_000_000) * pricing.outputPer1MTokensUsd;
  const cachedCostUsd = ((tokens.cachedTokens || 0) / 1_000_000) * (pricing.cachedPer1MTokensUsd ?? pricing.inputPer1MTokensUsd * 0.5);
  const reasoningCostUsd = ((tokens.reasoningTokens || 0) / 1_000_000) * (pricing.reasoningPer1MTokensUsd ?? pricing.outputPer1MTokensUsd);

  const actualCostUsd = inputCostUsd + outputCostUsd + cachedCostUsd + reasoningCostUsd;
  const actualCostInr = actualCostUsd * config.usdToInrRate;

  // Credit conversion formula: CEILING((C * pricing multiplier) / credit value)
  const rawCredits = (actualCostInr * config.pricingMultiplier) / config.creditValueInr;
  const creditsCharged = Math.max(1, Math.ceil(rawCredits));

  return {
    actualCostUsd,
    actualCostInr,
    creditsCharged,
    pricingConfigVersion: config.version,
    usdToInrRate: config.usdToInrRate,
    pricingMultiplier: config.pricingMultiplier,
    creditValueInr: config.creditValueInr,
  };
}


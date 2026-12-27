import type { Db } from "mongodb";
import { extractNormalizedUsage, recordNovaUsageEvent } from "./metering";
import { calculateActualCostAndCredits, getEffectivePricingConfig } from "./pricingConfig";
import {
  DEFAULT_OPENROUTER_APP_NAME,
  DEFAULT_OPENROUTER_SITE_URL,
  extractAssistantMessageText,
  getProviderConfigs,
} from "./providers";

const TIMEOUT_MS = 14_000;

export function readJsonObject(raw: string): Record<string, unknown> | null {
  const text = raw.replace(/<think>[\s\S]*?<\/think>/gi, "");
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return null;
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Asks the AI services in order until one gives an answer `parse` accepts.
 * Returns null when none does. The cost is recorded for the admin pages, but
 * the student pays no credits.
 */
export async function askForJson<T>(input: {
  db: Db;
  userId: string;
  problemId: string;
  capability: string;
  system: string;
  user: string;
  maxTokens: number;
  parse: (value: Record<string, unknown>) => T | null;
}): Promise<T | null> {
  const pricing = await getEffectivePricingConfig(input.db);
  const off = new Set((pricing.emergencyDisabledProviders ?? []).map((name) => name.toLowerCase()));

  for (const provider of getProviderConfigs()) {
    if (off.has(provider.provider.toLowerCase())) continue;
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.apiKey}`,
      };
      if (provider.provider === "openrouter") {
        headers["HTTP-Referer"] = process.env.OPENROUTER_SITE_URL || DEFAULT_OPENROUTER_SITE_URL;
        headers["X-Title"] = process.env.OPENROUTER_APP_NAME || DEFAULT_OPENROUTER_APP_NAME;
      }
      const res = await fetch(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        body: JSON.stringify({
          model: provider.model,
          messages: [
            { role: "system", content: input.system },
            { role: "user", content: input.user },
          ],
          temperature: 0.2,
          max_tokens: input.maxTokens,
          stream: false,
        }),
      });
      if (!res.ok) {
        console.warn(`[Nova ${input.capability}] ${provider.provider} answered ${res.status}.`);
        continue;
      }
      const body = await res.json();
      const text = extractAssistantMessageText(body, { allowReasoningFallback: true });
      const tokens = extractNormalizedUsage(body, input.system.length + input.user.length, text.length);
      const cost = calculateActualCostAndCredits(provider.provider, provider.model, tokens, pricing);
      await recordNovaUsageEvent(input.db, {
        requestId: `${input.capability}_${crypto.randomUUID()}`,
        userId: input.userId,
        conversationId: "",
        problemId: input.problemId,
        capability: input.capability,
        provider: provider.provider,
        model: provider.model,
        inputTokens: tokens.inputTokens,
        outputTokens: tokens.outputTokens,
        cachedTokens: tokens.cachedTokens ?? 0,
        reasoningTokens: tokens.reasoningTokens ?? 0,
        actualCostUsd: cost.actualCostUsd,
        actualCostInr: cost.actualCostInr,
        inrExchangeRate: cost.usdToInrRate,
        novaCreditsCharged: 0,
        pricingConfigVersion: cost.pricingConfigVersion,
        executionStatus: "SUCCESS",
        timestamp: new Date(),
      }).catch(() => {});
      const value = readJsonObject(text);
      const parsed = value && input.parse(value);
      if (parsed) return parsed;
      console.warn(`[Nova ${input.capability}] ${provider.provider} gave an unusable answer.`);
    } catch (error) {
      console.warn(`[Nova ${input.capability}] ${provider.provider} failed:`, error instanceof Error ? error.name : error);
    }
  }
  return null;
}

import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import {
  appendNovaConversationMessage,
  claimNovaCreditRequest,
  getOrCreateNovaConversation,
  releaseNovaCreditClaim,
  sanitizeNovaMessage,
} from "@/lib/nova/conversations";
import { mentorFallback, mentorPrompt } from "@/lib/nova/mentor";
import { extractNormalizedUsage } from "@/lib/nova/metering";
import { releaseReservation, reserveCredits, settleReservation } from "@/lib/nova/reservationEngine";
import { reconcileAndGetWallet } from "@/lib/nova/allocationEngine";
import { getEffectivePricingConfig } from "@/lib/nova/pricingConfig";
import { routeModelForTier } from "@/lib/nova/modelRouter";
import {
  DEFAULT_OPENROUTER_APP_NAME,
  extractAssistantMessageText,
  getProviderConfigs,
  type LlmProviderConfig,
} from "@/lib/nova/providers";
import { ProjectError, openProject } from "@/lib/projectAccess";
import { findRole } from "@/lib/roles/guide";
import { readFindings } from "@/lib/roles/findings";
import { loadRoles } from "@/lib/roles/work";
import { resolveAppBaseUrl } from "@/lib/security/appBaseUrl";
import { takeAttempt } from "@/lib/security/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

const MAX_QUESTION = 4_000;
const MAX_ANSWER_TOKENS = 900;
const TIMEOUT_MS = 12_000;
const MAX_QUESTIONS_PER_MINUTE = 10;

type ChatMessage = { role: "user" | "assistant" | "system"; content: string };

const json = (body: unknown, status = 200) => applyNoStoreHeaders(NextResponse.json(body, { status }));

function failed(error: unknown, message: string) {
  if (error instanceof ProjectError) return json({ ok: false, error: error.message }, error.status);
  console.error("[Nova chat] Failed:", error instanceof Error ? error.message : error);
  return json({ ok: false, error: message }, 500);
}

/** The saved conversation of one project. */
export async function GET(req: Request) {
  try {
    const project = await openProject(req, new URL(req.url).searchParams.get("problemId"));
    const conversation = await getOrCreateNovaConversation(project.db, project.userId, project.problemId);
    return json({ ok: true, ...conversation });
  } catch (error) {
    return failed(error, "Your conversation with Nova could not be loaded.");
  }
}

function selectBoundedHistoryMessages(
  messages: Array<{ role: "user" | "assistant"; content: string }>,
  maxMessages = 6,
  maxChars = 4_000
): Array<{ role: "user" | "assistant"; content: string }> {
  const selected: Array<{ role: "user" | "assistant"; content: string }> = [];
  let total = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg?.content) continue;
    const clipped = msg.content.slice(0, 1_500);
    if (selected.length >= maxMessages || total + clipped.length > maxChars) break;
    selected.push({ role: msg.role, content: clipped });
    total += clipped.length;
  }
  return selected.reverse();
}

/** One question to Nova. Uses credits only when an AI service really answered. */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const project = await openProject(req, body?.problemId);
    const { db, userId, problemId } = project;
    const question = sanitizeNovaMessage(
      typeof body.message === "string" ? body.message.slice(0, MAX_QUESTION) : ""
    );
    if (!question) return json({ ok: false, error: "Write a question first." }, 400);
    // An answer is charged after it arrives, so many questions at once could cost more than the plan has.
    const limit = { key: ["nova-chat", userId], max: MAX_QUESTIONS_PER_MINUTE, windowMs: 60_000 };
    if (!(await takeAttempt([limit]))) {
      const message = "You're asking very quickly. Please wait a minute and ask again.";
      return json({ ok: false, error: "TOO_MANY_QUESTIONS", message }, 429);
    }
    const role = findRole(body.roleId);

    const conversation = await getOrCreateNovaConversation(db, userId, problemId);
    const claimId =
      (typeof body.requestId === "string" && body.requestId.trim().slice(0, 100)) ||
      createHash("sha256").update(`${conversation.conversationId}:${question}`).digest("hex");
    if (!(await claimNovaCreditRequest(db, userId, problemId, claimId))) {
      return json(
        { ok: false, error: "CONCURRENT_REQUEST", message: "Nova is already answering this question." },
        409
      );
    }

    let reservationId: string | undefined;
    let settled = false;
    let answered = false;
    try {
      // The plan comes from the account itself. The saved wallet can be out of
      // date after a plan ends or a refund.
      const { PaymentService } = await import("@/lib/paymentService");
      const account = await PaymentService.getAccountSubscription(project.sessionUserId);
      const userSubscription = {
        plan: account.plan,
        status: account.status,
        expiryDate: account.expiryDate ?? null,
      };
      const { tier: userTier } = await reconcileAndGetWallet(db, userId, userSubscription);

      // Credits are set aside before the AI is asked and charged by real use afterwards.
      const reserved = await reserveCredits(db, {
        userId,
        conversationId: conversation.conversationId,
        problemId,
        estimatedCredits: userTier === "FREE" ? 2 : 5,
        userSubscription,
      });
      if (!reserved.success) {
        return json(
          {
            ok: false,
            error: "INSUFFICIENT_CREDITS",
            message:
              reserved.message ||
              "You've used all the questions in your plan. You can still do the role work, because reviews are free.",
          },
          402
        );
      }
      reservationId = reserved.reservationId!;

      await appendNovaConversationMessage(db, userId, problemId, conversation.conversationId, "user", question);
      const view = await loadRoles(project);
      const messages: ChatMessage[] = [
        { role: "system", content: mentorPrompt(view, role, readFindings(project.journey?.phases)) },
        ...selectBoundedHistoryMessages(conversation.messages, 6, 4_000),
        { role: "user", content: question },
      ];

      const pricingConfig = await getEffectivePricingConfig(db);
      const routeResult = routeModelForTier({
        tier: userTier,
        mentorMode: "UNDERSTAND",
        config: pricingConfig,
      });

      const allowedProviderMap = new Map<LlmProviderConfig["provider"], (typeof routeResult.allowedProviders)[number]>();
      for (const p of routeResult.allowedProviders) {
        allowedProviderMap.set(p.provider, p);
        if (p.provider === "groq") {
          allowedProviderMap.set("groq_backup", p);
        }
      }

      const availableProviders = getProviderConfigs();
      const providers = availableProviders
        .filter((p) => allowedProviderMap.has(p.provider))
        .map((p) => {
          const routed = allowedProviderMap.get(p.provider)!;
          return {
            ...p,
            model: routed.model || p.model,
            maxTokens: Math.min(routed.maxTokens || routeResult.maxOutputTokens, routeResult.maxOutputTokens),
            temperature: routed.temperature,
          };
        });

      let answer = "";
      let usedProvider: LlmProviderConfig["provider"] = "groq";
      let usedModel = "";
      let answerData: Parameters<typeof extractNormalizedUsage>[0] = null;
      for (const provider of providers) {
        try {
          const headers: Record<string, string> = {
            "Content-Type": "application/json",
            Authorization: `Bearer ${provider.apiKey}`,
          };
          if (provider.provider === "openrouter") {
            headers["HTTP-Referer"] = process.env.OPENROUTER_SITE_URL || resolveAppBaseUrl(req);
            headers["X-Title"] = process.env.OPENROUTER_APP_NAME || DEFAULT_OPENROUTER_APP_NAME;
          }
          const res = await fetch(`${provider.baseUrl}/chat/completions`, {
            method: "POST",
            headers,
            signal: AbortSignal.timeout(TIMEOUT_MS),
            body: JSON.stringify({
              model: provider.model,
              messages,
              temperature: provider.temperature ?? 0.5,
              max_tokens: Math.min(provider.maxTokens ?? MAX_ANSWER_TOKENS, MAX_ANSWER_TOKENS),
              stream: false,
            }),
          });
          if (!res.ok) {
            console.warn(`[Nova chat] ${provider.provider} answered ${res.status}.`);
            continue;
          }
          const data = await res.json();
          answer = sanitizeNovaMessage(extractAssistantMessageText(data).replace(/<think>[\s\S]*?(<\/think>|$)/gi, ""));
          if (!answer) continue;
          if (data?.choices?.[0]?.finish_reason === "length") answer += "\n\nThere is more. Ask me to go on.";
          usedProvider = provider.provider;
          usedModel = provider.model;
          answerData = data;
          answered = true;
          break;
        } catch (error) {
          console.warn(`[Nova chat] ${provider.provider} failed:`, error instanceof Error ? error.name : error);
        }
      }

      if (!answered) answer = mentorFallback(role);
      await appendNovaConversationMessage(db, userId, problemId, conversation.conversationId, "assistant", answer);

      if (answered) {
        const promptChars = messages.reduce((sum, message) => sum + message.content.length, 0);
        const tokens = extractNormalizedUsage(answerData, promptChars, answer.length);
        // Saved before charging, so a failed charge can still be put right later.
        await db
          .collection("nova_credit_reservations")
          .updateOne(
            { reservationId },
            { $set: { provider: usedProvider, model: usedModel, tokens, lastProviderResponseAt: new Date() } }
          )
          .catch(() => {});
        try {
          await settleReservation(db, {
            reservationId,
            userId,
            conversationId: conversation.conversationId,
            problemId,
            provider: usedProvider,
            model: usedModel,
            tokens,
            executionStatus: "SUCCESS",
          });
          settled = true;
        } catch (error) {
          console.error("[Nova chat] The answer was given but its credits could not be charged.", {
            reservationId,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      return json({
        ok: true,
        mode: answered ? "llm" : "local",
        conversationId: conversation.conversationId,
        message: answer,
      });
    } finally {
      if (reservationId && !settled && !answered) {
        await releaseReservation(db, reservationId, userId, "NO_AI_ANSWER").catch(() => {});
      }
      await releaseNovaCreditClaim(db, userId, problemId, claimId).catch((error) => {
        console.warn("[Nova chat] The request marker could not be removed.", error);
      });
    }
  } catch (error) {
    return failed(error, "Nova could not answer. Please try again.");
  }
}

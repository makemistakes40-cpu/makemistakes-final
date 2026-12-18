import { getEffectivePricingConfig } from "@/lib/nova/pricingConfig";
import {
  DEFAULT_OPENROUTER_APP_NAME,
  extractAssistantMessageText,
  getProviderConfigs,
  type LlmProviderConfig,
} from "@/lib/nova/providers";
import { resolveAppBaseUrl } from "@/lib/security/appBaseUrl";
import type { Db } from "mongodb";

export const MAX_PDF_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB safe under Vercel 4.5 MB limit
const MAX_PROMPT_PDF_CHARS = 14_000;
const MIN_READABLE_TEXT_CHARS = 30;

export interface PdfConfidenceQuestion {
  id: string;
  question: string;
  focusArea: string;
  whyItMatters: string;
  expectedSignal: string;
}

export interface PdfConfidenceAnalysis {
  fileName: string;
  pageCount: number;
  extractedChars: number;
  documentSummary: string;
  questions: PdfConfidenceQuestion[];
  source: "nova" | "extracted";
}

let workerInitialized = false;

export function hasPdfMagicHeader(buffer: Buffer): boolean {
  if (!Buffer.isBuffer(buffer) || buffer.length < 5) return false;
  return buffer.subarray(0, 5).toString("latin1") === "%PDF-";
}

/**
 * Normalizes extracted PDF text by removing pdf-parse page footer markers and
 * collapsing excessive whitespace while preserving paragraph breaks.
 */
export function normalizeExtractedPdfText(raw: string): string {
  return String(raw || "")
    .replace(/\r\n?/g, "\n")
    .replace(/\n*--\s*\d+\s+of\s+\d+\s*--\n*/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Extracts readable text and page count from a validated PDF buffer using pdf-parse v2.
 */
export async function extractPdfTextFromBuffer(
  buffer: Buffer
): Promise<{ text: string; pageCount: number }> {
  if (!hasPdfMagicHeader(buffer)) {
    throw Object.assign(new Error("Uploaded file is not a valid PDF document."), { status: 400 });
  }
  if (buffer.length > MAX_PDF_UPLOAD_BYTES) {
    throw Object.assign(
      new Error("PDF file exceeds the 4 MB limit. Upload a smaller or compressed PDF."),
      { status: 413 }
    );
  }

  const { PDFParse } = await import("pdf-parse");
  if (!workerInitialized) {
    try {
      const { getData } = await import("pdf-parse/worker");
      PDFParse.setWorker(getData());
    } catch {
      // Node runtime can still operate with default resolution when worker helper is unavailable.
    }
    workerInitialized = true;
  }

  const parser = new PDFParse({ data: buffer });
  try {
    const result = await parser.getText();
    const cleaned = normalizeExtractedPdfText(result?.text || "");
    if (cleaned.length < MIN_READABLE_TEXT_CHARS) {
      throw Object.assign(
        new Error(
          "No readable text was found in this PDF. If it is a scanned image-only PDF, export a text-based PDF and try again."
        ),
        { status: 422 }
      );
    }
    return {
      text: cleaned,
      pageCount: typeof result?.total === "number" && result.total > 0 ? result.total : 1,
    };
  } finally {
    await parser.destroy().catch(() => {});
  }
}

function truncatePdfForPrompt(text: string): string {
  if (text.length <= MAX_PROMPT_PDF_CHARS) return text;
  const slice = text.slice(0, MAX_PROMPT_PDF_CHARS);
  const lastBreak = slice.lastIndexOf("\n");
  return (lastBreak > MAX_PROMPT_PDF_CHARS * 0.7 ? slice.slice(0, lastBreak) : slice) +
    "\n\n[Truncated after initial document excerpt for analysis]";
}

/**
 * Parses Nova's JSON output (handling optional markdown code fences) into typed questions.
 */
export function parseGeneratedPdfAnalysis(raw: string): {
  documentSummary: string;
  questions: PdfConfidenceQuestion[];
} | null {
  if (!raw || typeof raw !== "string") return null;
  const stripped = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  const jsonStart = stripped.indexOf("{");
  const jsonEnd = stripped.lastIndexOf("}");
  if (jsonStart === -1 || jsonEnd <= jsonStart) return null;

  try {
    const parsed = JSON.parse(stripped.slice(jsonStart, jsonEnd + 1)) as {
      documentSummary?: unknown;
      questions?: unknown;
    };
    const summary =
      typeof parsed.documentSummary === "string" && parsed.documentSummary.trim()
        ? parsed.documentSummary.trim().slice(0, 400)
        : "Uploaded document analyzed.";

    if (!Array.isArray(parsed.questions)) return null;
    const questions: PdfConfidenceQuestion[] = parsed.questions
      .map((item, idx): PdfConfidenceQuestion | null => {
        if (!item || typeof item !== "object") return null;
        const rec = item as Record<string, unknown>;
        const qText = typeof rec.question === "string" ? rec.question.trim() : "";
        if (!qText) return null;
        return {
          id: typeof rec.id === "string" && rec.id.trim() ? rec.id.trim() : `q${idx + 1}`,
          question: qText.slice(0, 320),
          focusArea:
            typeof rec.focusArea === "string" && rec.focusArea.trim()
              ? rec.focusArea.trim().slice(0, 60)
              : "Document Check",
          whyItMatters:
            typeof rec.whyItMatters === "string" && rec.whyItMatters.trim()
              ? rec.whyItMatters.trim().slice(0, 240)
              : "Confirms your understanding of this section in the uploaded PDF.",
          expectedSignal:
            typeof rec.expectedSignal === "string" && rec.expectedSignal.trim()
              ? rec.expectedSignal.trim().slice(0, 320)
              : "Reference the specific requirement, decision, or constraint written in your document.",
        };
      })
      .filter((q): q is PdfConfidenceQuestion => q !== null)
      .slice(0, 5);

    if (questions.length === 0) return null;
    return { documentSummary: summary, questions };
  } catch {
    return null;
  }
}

/**
 * Deterministic fallback grounded strictly in extracted document lines when no LLM provider responds.
 */
export function buildFallbackPdfAnalysis(
  text: string,
  fileName: string
): { documentSummary: string; questions: PdfConfidenceQuestion[] } {
  const lines = text
    .split(/\n+/)
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length >= 18);

  const uniqueSnippets: string[] = [];
  for (const line of lines) {
    if (uniqueSnippets.length >= 4) break;
    if (!uniqueSnippets.some((existing) => existing.toLowerCase() === line.toLowerCase())) {
      uniqueSnippets.push(line.slice(0, 140));
    }
  }

  const lead = uniqueSnippets[0] || fileName;
  const documentSummary = `Extracted content from "${fileName}" beginning with: ${lead}`;

  const questions: PdfConfidenceQuestion[] = [];
  if (uniqueSnippets[0]) {
    questions.push({
      id: "q1",
      focusArea: "Core Objective",
      question: `Your document opens around "${uniqueSnippets[0]}". How would you summarize the primary problem or goal this PDF defines in your own words?`,
      whyItMatters: "Verifies you understand the main objective before submitting your work.",
      expectedSignal: `Explains the core intent described near "${uniqueSnippets[0]}".`,
    });
  }
  if (uniqueSnippets[1]) {
    questions.push({
      id: "q2",
      focusArea: "Key Requirement",
      question: `The PDF mentions "${uniqueSnippets[1]}". What concrete deliverables, APIs, or user behaviors are required to satisfy this point?`,
      whyItMatters: "Checks that requirements in the PDF translate into verifiable implementation details.",
      expectedSignal: `Connects "${uniqueSnippets[1]}" to specific components or acceptance criteria.`,
    });
  }
  if (uniqueSnippets[2]) {
    questions.push({
      id: "q3",
      focusArea: "Constraints & Scope",
      question: `Regarding "${uniqueSnippets[2]}", what edge cases, constraints, or dependencies in your document must hold true in production?`,
      whyItMatters: "Builds confidence on boundaries and risks covered inside your uploaded doc.",
      expectedSignal: `Identifies key constraints or failure cases tied to "${uniqueSnippets[2]}".`,
    });
  }
  if (questions.length < 3) {
    questions.push({
      id: `q${questions.length + 1}`,
      focusArea: "Implementation Verification",
      question: `Based on "${fileName}", how would you demonstrate that your implementation matches what is written in this document?`,
      whyItMatters: "Ensures alignment between your PDF specification and your submitted evidence.",
      expectedSignal: "Lists concrete checks or outputs directly matching the uploaded PDF.",
    });
  }

  return { documentSummary: documentSummary.slice(0, 400), questions };
}

export interface GeneratePdfQuestionsInput {
  fileName: string;
  buffer: Buffer;
  productName?: string;
  stepTitle?: string;
  db?: Db | null;
  req?: Request;
  providerConfigs?: LlmProviderConfig[];
  fetchImpl?: typeof fetch;
}

/**
 * Extracts text from an uploaded PDF and uses Nova AI to generate 3-5 targeted
 * confidence-check questions grounded strictly in the document's contents.
 */
export async function analyzePdfAndGenerateQuestions(
  input: GeneratePdfQuestionsInput
): Promise<PdfConfidenceAnalysis> {
  const { text, pageCount } = await extractPdfTextFromBuffer(input.buffer);
  const excerpt = truncatePdfForPrompt(text);

  let providers = input.providerConfigs ?? getProviderConfigs();
  if (input.db) {
    try {
      const pricing = await getEffectivePricingConfig(input.db);
      const disabled = new Set(
        (pricing.emergencyDisabledProviders || []).map((p) => p.toLowerCase())
      );
      if (disabled.size > 0) {
        providers = providers.filter((p) => !disabled.has(p.provider.toLowerCase()));
      }
    } catch {
      // Fall through with configured providers if pricing lookup is unavailable.
    }
  }

  const contextHint = [
    input.productName ? `Project: ${input.productName}` : "",
    input.stepTitle ? `Current Mission: ${input.stepTitle}` : "",
    `File Name: ${input.fileName}`,
    `Page Count: ${pageCount}`,
  ]
    .filter(Boolean)
    .join(" | ");

  const systemPrompt = `You are Nova, a senior software engineering mentor on MakeMistakes.
A student just uploaded a PDF document from their computer so you can check how confidently they understand what is actually inside their document (for example a PRD, spec, architecture doc, or notes).

Rules:
- Read the uploaded PDF excerpt carefully. Base every question ONLY on real facts, requirements, features, metrics, APIs, flows, or constraints written in the uploaded PDF excerpt. Do NOT invent features not present in the PDF.
- Generate 4 concise, sharp confidence-check questions (minimum 3, maximum 5) that test whether the student clearly understands what is in their document.
- Return ONLY valid raw JSON matching this exact schema (no markdown outside JSON):
{
  "documentSummary": "1-2 sentence factual summary of what this uploaded PDF contains",
  "questions": [
    {
      "id": "q1",
      "focusArea": "Short 2-4 word topic from the PDF",
      "question": "Clear, specific question referencing details in the uploaded PDF",
      "whyItMatters": "1 sentence on what answering this verifies",
      "expectedSignal": "1-2 sentences describing what a confident, accurate answer based on the PDF covers"
    }
  ]
}`;

  const userPrompt = `CONTEXT: ${contextHint}\n\nUPLOADED PDF EXCERPT:\n"""\n${excerpt}\n"""`;
  const fetchFn = input.fetchImpl ?? fetch;

  for (const provider of providers) {
    try {
      const headers: Record<string, string> = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${provider.apiKey}`,
      };
      if (provider.provider === "openrouter" && input.req) {
        headers["HTTP-Referer"] = process.env.OPENROUTER_SITE_URL || resolveAppBaseUrl(input.req);
        headers["X-Title"] = process.env.OPENROUTER_APP_NAME || DEFAULT_OPENROUTER_APP_NAME;
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14_000);
      const res = await fetchFn(`${provider.baseUrl}/chat/completions`, {
        method: "POST",
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: provider.model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt },
          ],
          temperature: 0.3,
          max_tokens: 1200,
          stream: false,
        }),
      }).finally(() => clearTimeout(timer));

      if (!res.ok) continue;
      const payload = await res.json();
      const assistantText = extractAssistantMessageText(payload);
      const parsed = parseGeneratedPdfAnalysis(assistantText);
      if (parsed) {
        return {
          fileName: input.fileName,
          pageCount,
          extractedChars: text.length,
          documentSummary: parsed.documentSummary,
          questions: parsed.questions,
          source: "nova",
        };
      }
    } catch {
      // Try next configured provider or deterministic fallback.
    }
  }

  const fallback = buildFallbackPdfAnalysis(text, input.fileName);
  return {
    fileName: input.fileName,
    pageCount,
    extractedChars: text.length,
    documentSummary: fallback.documentSummary,
    questions: fallback.questions,
    source: "extracted",
  };
}

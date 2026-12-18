import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { requireOwnedWorkspace } from "@/lib/security/workspaceOwnership";
import { validatePdfQuestionAnswer } from "@/lib/nova/pdfQuestionGenerator";

export const runtime = "nodejs";
export const maxDuration = 60;

function jsonError(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

function cleanString(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

/**
 * POST /api/nova/pdf-questions/validate
 *
 * Checks a student's typed answer to a PDF confidence-check question against
 * the uploaded PDF excerpt and returns verdict + feedback + suggested answer.
 */
export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) {
      return jsonError("Authentication required", 401);
    }

    const body = await req.json().catch(() => ({}));
    const problemId = cleanString(body?.problemId, 120);
    const fileName = cleanString(body?.fileName, 180) || "uploaded.pdf";
    const question = cleanString(body?.question, 500);
    const userAnswer = cleanString(body?.userAnswer, 4_000);
    const expectedSignal = cleanString(body?.expectedSignal, 800);
    const documentExcerpt = cleanString(body?.documentExcerpt, 16_000);

    if (!question) {
      return jsonError("Question text is required.", 400);
    }
    if (!userAnswer) {
      return jsonError("Please type an answer before checking.", 400);
    }

    if (problemId) {
      await requireOwnedWorkspace(identity, problemId);
    }

    let db = null;
    try {
      db = await getDb();
    } catch {
      db = null;
    }

    const evaluation = await validatePdfQuestionAnswer({
      fileName,
      question,
      userAnswer,
      expectedSignal: expectedSignal || undefined,
      documentExcerpt: documentExcerpt || undefined,
      db,
      req,
    });

    return NextResponse.json(
      { ok: true, ...evaluation },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (error: unknown) {
    const status =
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      typeof (error as { status?: unknown }).status === "number"
        ? (error as { status: number }).status
        : 500;
    const msg =
      error instanceof Error && status < 500
        ? error.message
        : "Unable to validate your answer right now. Please try again.";
    if (status >= 500) {
      console.error("[Nova PDF Validate] Answer validation failed:", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    }
    return jsonError(msg, status);
  }
}

import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getAuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { requireOwnedWorkspace } from "@/lib/security/workspaceOwnership";
import {
  analyzePdfAndGenerateQuestions,
  MAX_PDF_UPLOAD_BYTES,
} from "@/lib/nova/pdfQuestionGenerator";

export const runtime = "nodejs";
export const maxDuration = 60;

function jsonError(error: string, status = 400) {
  return NextResponse.json({ ok: false, error }, { status });
}

function cleanField(value: FormDataEntryValue | null, limit = 160): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

/**
 * POST /api/nova/pdf-questions
 *
 * Accepts a local PDF upload (e.g. PRD, spec, architecture doc), extracts its text
 * server-side, and returns targeted Nova confidence-check questions grounded in
 * the document contents. Completely isolated from submission and grading routes.
 */
export async function POST(req: Request) {
  try {
    const identity = await getAuthenticatedIdentity(req);
    if (!identity) {
      return jsonError("Authentication required", 401);
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return jsonError("Expected multipart/form-data with a PDF file.", 400);
    }

    const fileEntry = formData.get("file");
    if (!fileEntry || typeof fileEntry === "string") {
      return jsonError("Please select a PDF file to upload.", 400);
    }

    const fileName = (fileEntry.name || "uploaded.pdf").trim().slice(0, 180);
    const mime = (fileEntry.type || "").toLowerCase();
    const isPdfName = fileName.toLowerCase().endsWith(".pdf");
    const isPdfMime = mime === "application/pdf" || mime === "" || mime === "application/octet-stream";
    if (!isPdfName && mime !== "application/pdf") {
      return jsonError("Only PDF (.pdf) documents are supported.", 400);
    }
    if (!isPdfMime && !isPdfName) {
      return jsonError("Unsupported file type. Please upload a .pdf document.", 400);
    }

    if (fileEntry.size === 0) {
      return jsonError("Uploaded PDF file is empty.", 400);
    }
    if (fileEntry.size > MAX_PDF_UPLOAD_BYTES) {
      return jsonError("PDF file exceeds the 4 MB maximum upload size.", 413);
    }

    const problemId = cleanField(formData.get("problemId"), 120);
    const stepTitle = cleanField(formData.get("stepTitle"), 160);
    const productName = cleanField(formData.get("productName"), 120);
    const deliverableLabel = cleanField(formData.get("deliverableLabel"), 160);

    let db = null;
    if (problemId) {
      await requireOwnedWorkspace(identity, problemId);
    }
    try {
      db = await getDb();
    } catch {
      db = null;
    }

    const arrayBuffer = await fileEntry.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    const analysis = await analyzePdfAndGenerateQuestions({
      fileName,
      buffer,
      productName: productName || undefined,
      stepTitle: stepTitle || undefined,
      deliverableLabel: deliverableLabel || undefined,
      db,
      req,
    });

    return NextResponse.json(
      { ok: true, ...analysis },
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
        : "Unable to analyze the uploaded PDF right now. Please try again.";
    if (status >= 500) {
      console.error("[Nova PDF Questions] Analysis failed:", {
        errorName: error instanceof Error ? error.name : "UnknownError",
      });
    }
    return jsonError(msg, status);
  }
}

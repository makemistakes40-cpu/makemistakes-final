import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { finishInterview, loadInterviews, saveInterview, startInterview } from "@/lib/interview";
import { ProjectError, openProject } from "@/lib/projectAccess";
import { takeAttempt } from "@/lib/security/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => applyNoStoreHeaders(NextResponse.json(body, { status }));

function failed(error: unknown, message: string) {
  if (error instanceof ProjectError) return json({ error: error.message }, error.status);
  console.error("[Interview] Failed:", error);
  return json({ error: message }, 500);
}

/** The student's practice interviews about one product. */
export async function GET(req: Request) {
  try {
    const project = await openProject(req, new URL(req.url).searchParams.get("problemId"));
    return json(await loadInterviews(project));
  } catch (error) {
    return failed(error, "Your interview practice could not be loaded. Please try again.");
  }
}

/** Starts a practice, saves answers, or asks Nova for feedback on them. */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const project = await openProject(req, body?.problemId);
    if (body.action === "start" || body.action === "finish") {
      const limit = { key: ["interview", project.userId], max: 20, windowMs: 60 * 60_000 };
      if (!(await takeAttempt([limit]))) {
        return json({ error: "That's a lot at once. Please wait an hour. Your answers are saved." }, 429);
      }
    }
    const result =
      body.action === "start"
        ? await startInterview(project)
        : body.action === "save"
          ? await saveInterview(project, body.number, body.answers)
          : body.action === "finish"
            ? await finishInterview(project, body.number, body.answers)
            : { problem: "Unknown action.", status: 400 };
    return "problem" in result ? json({ error: result.problem }, result.status) : json(result);
  } catch (error) {
    return failed(error, "Your practice could not be saved. Please try again.");
  }
}

import { NextResponse } from "next/server";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { ProjectError, openProject } from "@/lib/projectAccess";
import { loadRoles, reviewRole, saveDraft, saveLiked } from "@/lib/roles/work";
import { takeAttempt } from "@/lib/security/rateLimit";

export const runtime = "nodejs";
export const maxDuration = 60;

const json = (body: unknown, status = 200) => applyNoStoreHeaders(NextResponse.json(body, { status }));

function failed(error: unknown, message: string) {
  if (error instanceof ProjectError) return json({ error: error.message }, error.status);
  console.error("[Roles] Failed:", error);
  return json({ error: message }, 500);
}

/** The student's work in all roles of one project. */
export async function GET(req: Request) {
  try {
    const project = await openProject(req, new URL(req.url).searchParams.get("problemId"));
    return json(await loadRoles(project));
  } catch (error) {
    return failed(error, "Your work could not be loaded. Please try again.");
  }
}

/** Saves a draft, asks for a review, or notes whether the student liked the work. */
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const project = await openProject(req, body?.problemId);
    if (body.action === "review") {
      const limit = { key: ["role-review", project.userId], max: 40, windowMs: 60 * 60_000 };
      if (!(await takeAttempt([limit]))) {
        return json({ error: "That's a lot of reviews. Please wait an hour. Your answers are saved." }, 429);
      }
    }
    const result =
      body.action === "review"
        ? await reviewRole(project, body.roleId, body.answers)
        : body.action === "save"
          ? await saveDraft(project, body.roleId, body.answers)
          : body.action === "like"
            ? await saveLiked(project, body.roleId, body.liked === true)
            : { problem: "Unknown action.", status: 400 };
    return "problem" in result ? json({ error: result.problem }, result.status) : json(result);
  } catch (error) {
    return failed(error, "Your work could not be saved. Please try again.");
  }
}

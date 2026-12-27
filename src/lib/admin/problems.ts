import type { Db } from "mongodb";
import {
  clearLibraryCache,
  getLibrary,
  LEVELS,
  OVERRIDES_COLLECTION,
  type ProblemOverride,
} from "@/lib/problemLibrary";
import { DOMAINS } from "@/lib/problemLibraryData";
import type { PaginationParams } from "./types";

async function countByProblem(db: Db, collection: string, problemIds: string[]) {
  const rows = await db
    .collection(collection)
    .aggregate<{ _id: string; count: number }>([
      { $match: { problemId: { $in: problemIds } } },
      { $group: { _id: "$problemId", count: { $sum: 1 } } },
    ])
    .toArray();
  return new Map(rows.map((row) => [String(row._id), row.count]));
}

/** The problems students see, plus the hidden ones. */
export async function listAdminProblems(
  db: Db,
  params: PaginationParams & { search?: string; difficulty?: string; category?: string }
) {
  const search = params.search?.trim().toLowerCase();
  const wants = (filter: string | undefined, value: string) =>
    !filter || filter === "ALL" || filter.toLowerCase() === value.toLowerCase();

  const matching = [...(await getLibrary(db)).values()].filter(
    (problem) =>
      wants(params.difficulty, problem.level) &&
      wants(params.category, DOMAINS[problem.domain]) &&
      (!search ||
        [problem.problemId, problem.title, DOMAINS[problem.domain]].some((text) =>
          text.toLowerCase().includes(search)
        ))
  );
  const shown = matching.slice(params.skip, params.skip + params.pageSize);
  const ids = shown.map((problem) => problem.problemId);
  const [attempts, completions] = ids.length
    ? await Promise.all([
        countByProblem(db, "user_journeys", ids),
        countByProblem(db, "problem_completions", ids),
      ])
    : [new Map<string, number>(), new Map<string, number>()];

  return {
    items: shown.map((problem) => {
      const started = attempts.get(problem.problemId) ?? 0;
      const finished = completions.get(problem.problemId) ?? 0;
      return {
        problemId: problem.problemId,
        title: problem.title,
        background: problem.background,
        who: problem.who,
        firstVersion: problem.firstVersion,
        domain: problem.domain,
        category: DOMAINS[problem.domain],
        difficulty: problem.level,
        publicationStatus: problem.hidden ? "HIDDEN" : "PUBLISHED",
        accessTier: problem.isFree ? "FREE" : "PAID",
        edited: problem.edited,
        attempts: started,
        completions: finished,
        completionRatePct: started > 0 ? Math.round((finished / started) * 100) : 0,
      };
    }),
    total: matching.length,
    page: params.page,
    pageSize: params.pageSize,
    totalPages: Math.max(1, Math.ceil(matching.length / params.pageSize)),
  };
}

const LIMITS = { title: [15, 200], background: [40, 1500], who: [5, 300], firstVersion: [20, 800] } as const;
const FIELD_NAMES = {
  title: "The question",
  background: "What happens today",
  who: "Who has the problem",
  firstVersion: "The first version",
} as const;

/** Saves an admin's version of a problem. The original text stays in the code. */
export async function saveProblemChange(
  db: Db,
  problemId: string,
  input: Record<string, unknown>,
  adminEmail: string
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const problem = (await getLibrary(db)).get(problemId);
  if (!problem) return { ok: false, status: 404, error: "Problem not found." };
  const refuse = (error: string) => ({ ok: false as const, status: 400, error });

  const overrides = db.collection<ProblemOverride>(OVERRIDES_COLLECTION);
  if (input.restore === true) {
    await overrides.deleteOne({ _id: problemId });
    clearLibraryCache();
    return { ok: true };
  }

  const change: Omit<ProblemOverride, "_id"> = { updatedAt: new Date(), updatedBy: adminEmail };
  for (const field of Object.keys(LIMITS) as (keyof typeof LIMITS)[]) {
    const value = typeof input[field] === "string" ? input[field].replace(/\s+/g, " ").trim() : "";
    const [min, max] = LIMITS[field];
    if (value.length < min || value.length > max) {
      return refuse(`${FIELD_NAMES[field]} needs ${min} to ${max} characters.`);
    }
    change[field] = value;
  }
  const level = LEVELS.find((item) => item === input.level);
  if (!level) return refuse("Choose a level.");
  if (typeof input.domain !== "string" || !Object.hasOwn(DOMAINS, input.domain)) return refuse("Choose a domain.");
  if (problem.isFree && input.hidden === true) return refuse("The two free problems can't be hidden.");
  change.level = level;
  change.domain = input.domain as keyof typeof DOMAINS;
  change.hidden = input.hidden === true;

  await overrides.updateOne({ _id: problemId }, { $set: change }, { upsert: true });
  clearLibraryCache();
  return { ok: true };
}

import type { Db } from "mongodb";
import type { ProblemData } from "@/lib/problemContent";
import { formatProblemId, FREE_PROBLEM_IDS, normalizeProblemId } from "@/lib/problemId";
import { DOMAINS, LIBRARY_ROWS, type DomainKey } from "@/lib/problemLibraryData";

/**
 * The problems students choose from. The text is written in problemLibraryData.ts,
 * and an admin can change or hide a problem through `problem_overrides`. The old
 * imported list (`problems`) is read only for projects that were started from it.
 */

export const OVERRIDES_COLLECTION = "problem_overrides";
export const LEVELS = ["Beginner", "Intermediate", "Advanced"] as const;
export type Level = (typeof LEVELS)[number];

export interface ProblemText {
  title: string;
  background: string;
  who: string;
  firstVersion: string;
  domain: DomainKey;
  level: Level;
}

export interface ProblemOverride extends Partial<ProblemText> {
  _id: string; // the problem number, such as P000001
  hidden?: boolean;
  updatedAt?: Date;
  updatedBy?: string;
}

export interface LibraryProblem extends ProblemText {
  problemId: string;
  hidden: boolean;
  isFree: boolean;
  edited: boolean;
}

const WRITTEN: ReadonlyMap<string, ProblemText> = new Map(
  LIBRARY_ROWS.map(([number, level, domain, title, background, who, firstVersion]) => [
    formatProblemId(number),
    { title, background, who, firstVersion, domain, level: LEVELS[level - 1] },
  ])
);

const CACHE_MS = 30_000;
let cache = new WeakMap<object, { at: number; library: Map<string, LibraryProblem> }>();

/** Call after an admin changes a problem, so this server shows it at once. */
export function clearLibraryCache(): void {
  cache = new WeakMap();
}

/** Every problem in the library, hidden ones included, in number order. */
export async function getLibrary(db: Db): Promise<Map<string, LibraryProblem>> {
  const cached = cache.get(db);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.library;

  const overrides = new Map<string, ProblemOverride>();
  try {
    const docs = await db.collection<ProblemOverride>(OVERRIDES_COLLECTION).find({}).toArray();
    for (const doc of docs) overrides.set(String(doc._id), doc);
  } catch (error) {
    // The written texts still work without the admin's changes.
    console.error("[Library] Could not read problem changes:", error);
    if (cached) return cached.library;
  }

  const library = new Map<string, LibraryProblem>();
  for (const [problemId, text] of WRITTEN) {
    const change = overrides.get(problemId);
    const isFree = FREE_PROBLEM_IDS.includes(problemId);
    library.set(problemId, {
      problemId,
      title: change?.title || text.title,
      background: change?.background || text.background,
      who: change?.who || text.who,
      firstVersion: change?.firstVersion || text.firstVersion,
      domain: change?.domain || text.domain,
      level: change?.level || text.level,
      // Free students have only these two, so they can't be hidden.
      hidden: Boolean(change?.hidden) && !isFree,
      isFree,
      edited: Boolean(change),
    });
  }
  cache.set(db, { at: Date.now(), library });
  return library;
}

function toProblemData(problem: LibraryProblem, build?: unknown): ProblemData {
  return {
    problemId: problem.problemId,
    title: problem.title,
    problemStatement: problem.title,
    category: DOMAINS[problem.domain],
    difficulty: problem.level,
    learning: { level: problem.level },
    relatedInformation: {
      context: problem.background,
      affectedParties: [problem.who],
      opportunity: problem.firstVersion,
    },
    ...(build ? { build: build as ProblemData["build"] } : {}),
  };
}

/** Fields of the old import that nothing should show: a generated quiz and claims without a source. */
function fromOldImport(doc: Record<string, unknown>): ProblemData {
  const { _id, quiz, metadata, source, ...rest } = doc;
  void _id;
  void quiz;
  void metadata;
  void source;
  const title = String(rest.title || rest.problemStatement || rest.problemId);
  return {
    ...rest,
    problemId: String(rest.problemId),
    title,
    problemStatement: String(rest.problemStatement || title),
  };
}

/** Loads several problems at once. Numbers that don't exist are left out. */
export async function findProblems(db: Db, ids: string[]): Promise<Map<string, ProblemData>> {
  const wanted = [...new Set(ids)];
  const found = new Map<string, ProblemData>();
  if (wanted.length === 0) return found;

  const library = await getLibrary(db);
  const old: string[] = [];
  for (const id of wanted) {
    const problem = library.get(normalizeProblemId(id));
    if (problem) found.set(id, toProblemData(problem));
    else old.push(id);
  }
  if (old.length > 0) {
    const docs = await db.collection("problems").find({ problemId: { $in: old } }).toArray();
    for (const doc of docs) {
      const problem = fromOldImport(doc);
      if (old.includes(problem.problemId)) found.set(problem.problemId, problem);
    }
  }
  return found;
}

export async function findProblem(db: Db, id: string): Promise<ProblemData | null> {
  return (await findProblems(db, [id])).get(id) ?? null;
}

/** The domain a finished product counts towards, or null for an old problem without one. */
export async function getProblemDomain(db: Db, problemId: string): Promise<DomainKey | null> {
  return (await getLibrary(db)).get(normalizeProblemId(problemId))?.domain ?? null;
}

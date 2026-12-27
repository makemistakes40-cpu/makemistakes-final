import crypto from "crypto";
import type { Db } from "mongodb";
import { TOTAL_STEPS } from "@/lib/journeySteps";
import { isConfirmed } from "@/lib/leaderboard/eligibility";
import { findProblem, findProblems, getLibrary } from "@/lib/problemLibrary";
import { DOMAINS, type DomainKey } from "@/lib/problemLibraryData";
import { normalizeProblemId } from "@/lib/problemId";
import { acceptedOnly, type RoleStates } from "@/lib/roles/brief";
import { ROLES } from "@/lib/roles/guide";
import { loadRoleWork } from "@/lib/roles/work";

export interface PortfolioProject {
  problemId: string;
  title: string;
  background: string;
  who: string;
  /** What the student wrote in the Design step. */
  goal: string;
  features: string[];
  /** Roles whose work was reviewed and accepted. */
  roles: string[];
  domain: DomainKey | null;
  domainName: string;
  level: string;
  finished: boolean;
  confirmed: boolean;
  /** The step to open next, from 1 to 7. */
  step: number;
  completedSteps: number;
  startedAt: string | null;
  finishedAt: string | null;
  lastWorkedAt: string | null;
  liveUrl: string | null;
}

const text = (value: unknown, max = 600) =>
  typeof value === "string" ? value.trim().slice(0, max) : "";
const texts = (value: unknown, max: number) =>
  (Array.isArray(value) ? value : []).map((item) => text(item, 160)).filter(Boolean).slice(0, max);
const iso = (value: unknown) => {
  const date = value ? new Date(value as string) : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
};

/** Only ordinary web links may be shown as links on a page. */
export function webLink(value: unknown): string | null {
  const raw = text(value, 500);
  if (!raw) return null;
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:/i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Every project a student has started, most recent work first. */
export async function loadProjects(db: Db, userIds: string[]): Promise<PortfolioProject[]> {
  const mine = { userId: { $in: userIds } };
  const [completions, journeys, roleWork] = await Promise.all([
    db.collection("problem_completions").find(mine).toArray(),
    db
      .collection("user_journeys")
      .find(mine, {
        projection: {
          problemId: 1,
          status: 1,
          currentPhase: 1,
          createdAt: 1,
          updatedAt: 1,
          "phases.design.productGoal": 1,
          "phases.design.v1Features": 1,
          "phases.deploy.liveUrl": 1,
        },
      })
      .toArray(),
    loadRoleWork(db, userIds),
  ]);

  const finishedById = new Map(completions.map((doc) => [normalizeProblemId(String(doc.problemId)), doc]));
  const journeyById = new Map(journeys.map((doc) => [normalizeProblemId(String(doc.problemId)), doc]));
  const workById = new Map([...roleWork].map(([id, roles]) => [normalizeProblemId(id), roles]));
  const ids = [...new Set([...finishedById.keys(), ...journeyById.keys()])];
  const [problems, library] = await Promise.all([findProblems(db, ids), getLibrary(db)]);

  return ids
    .map((problemId): PortfolioProject => {
      const journey = journeyById.get(problemId);
      const completion = finishedById.get(problemId);
      const problem = problems.get(problemId);
      const domain = library.get(problemId)?.domain ?? null;
      const finished = completion?.status === "completed";
      const step = Math.min(TOTAL_STEPS, Math.max(1, Number(journey?.currentPhase) || 1));
      const design = journey?.phases?.design ?? {};
      return {
        problemId,
        title: problem?.title ?? `Project ${problemId}`,
        background: text(problem?.relatedInformation?.context),
        who: text(problem?.relatedInformation?.affectedParties?.[0], 200),
        goal: text(design.productGoal),
        features: texts(design.v1Features, 6),
        roles: ROLES.filter((role) => workById.get(problemId)?.[role.id]?.answers).map((role) => role.name),
        domain,
        domainName: domain ? DOMAINS[domain] : problem?.category ?? "",
        level: problem?.difficulty ?? "",
        finished,
        confirmed: isConfirmed(completion),
        step,
        completedSteps: finished ? TOTAL_STEPS : step - 1,
        startedAt: iso(completion?.startedAt ?? journey?.createdAt),
        finishedAt: finished ? iso(completion?.completedAt) : null,
        lastWorkedAt: iso(journey?.updatedAt ?? completion?.completedAt),
        liveUrl: webLink(journey?.phases?.deploy?.liveUrl),
      };
    })
    .sort((a, b) => (b.lastWorkedAt ?? "").localeCompare(a.lastWorkedAt ?? ""));
}

/* ---------- The public page ---------- */

export interface PublicPerson {
  name: string;
  bio: string;
  location: string;
  avatarUrl: string | null;
  links: { label: string; url: string }[];
}

export function toPublicPerson(profile: Record<string, unknown> | null | undefined): PublicPerson {
  const links = (
    [
      ["LinkedIn", profile?.linkedin],
      ["GitHub", profile?.github],
      ["Website", profile?.website],
    ] as const
  ).flatMap(([label, value]) => {
    const url = webLink(value);
    return url ? [{ label, url }] : [];
  });
  return {
    name: text(profile?.fullName, 100) || "Student",
    bio: text(profile?.bio),
    location: text(profile?.location, 100),
    avatarUrl: webLink(profile?.avatarUrl),
    links,
  };
}

function newSlug(name: string): string {
  const words = name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${words || "student"}-${crypto.randomBytes(3).toString("hex")}`;
}

export interface ShareState {
  isPublic: boolean;
  path: string | null;
}

export function shareState(profile: Record<string, unknown> | null | undefined): ShareState {
  const isPublic = profile?.portfolioPublic === true && typeof profile.publicSlug === "string";
  return { isPublic, path: isPublic ? `/p/${profile.publicSlug}` : null };
}

/** Turns the public page on or off. The address stays the same when it is turned on again. */
export async function setPortfolioPublic(
  db: Db,
  userIds: string[],
  isPublic: boolean
): Promise<ShareState | null> {
  const profiles = db.collection("user_profiles");
  const profile = await profiles.findOne({ userId: { $in: userIds } });
  if (!profile) return null;
  const publicSlug = profile.publicSlug || newSlug(text(profile.fullName, 100));
  await profiles.updateOne(
    { _id: profile._id },
    { $set: { portfolioPublic: isPublic, publicSlug, updatedAt: new Date() } }
  );
  return shareState({ portfolioPublic: isPublic, publicSlug });
}

export async function loadPublicPortfolio(
  db: Db,
  slug: string
): Promise<{ person: PublicPerson; projects: PortfolioProject[] } | null> {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const profile = await db
    .collection("user_profiles")
    .findOne({ publicSlug: slug, portfolioPublic: true });
  if (!profile) return null;
  const projects = await loadProjects(db, [String(profile.userId)]);
  return { person: toPublicPerson(profile), projects: projects.filter((project) => project.finished) };
}

export interface SharedWork {
  person: string;
  facts: { title: string; problem: string; goal: string };
  roles: RoleStates;
}

/** One finished product with the student's work in every role. Holds only accepted answers. */
export async function loadSharedWork(db: Db, userId: string, problemId: string): Promise<SharedWork | null> {
  const [project] = (await loadProjects(db, [userId])).filter((item) => item.problemId === problemId && item.finished);
  if (!project || project.roles.length === 0) return null;
  const [work, problem, profile] = await Promise.all([
    loadRoleWork(db, [userId]),
    findProblem(db, problemId),
    db.collection("user_profiles").findOne({ userId }),
  ]);
  const roles = [...work].find(([id]) => normalizeProblemId(id) === problemId)?.[1] ?? {};
  return {
    person: toPublicPerson(profile).name,
    facts: { title: project.title, problem: text(problem?.problemStatement, 900), goal: project.goal },
    roles: acceptedOnly(roles),
  };
}

export async function loadPublicWork(db: Db, slug: string, problemId: string): Promise<SharedWork | null> {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const profile = await db.collection("user_profiles").findOne({ publicSlug: slug, portfolioPublic: true });
  return profile ? loadSharedWork(db, String(profile.userId), problemId) : null;
}

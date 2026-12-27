import { createHash } from "node:crypto";
import type { Db, Document } from "mongodb";
import { findProblem } from "@/lib/problemLibrary";
import { redactSecrets } from "@/lib/security/secretRedaction";
import { askForJson } from "@/lib/nova/askForJson";
import type { OpenProject } from "@/lib/projectAccess";
import { ROLES, ROLE_COUNT, findRole, isRoleOpen, type Role } from "./guide";
import { readFindings } from "./findings";
import {
  MAX_ANSWER,
  TRIES_BEFORE_MOVING_ON,
  describeProduct,
  findPlainProblems,
  readReview,
  reviewMessages,
  type Answers,
  type Notes,
} from "./review";

/** One record per student and project, holding their work in every role. */
export const ROLE_WORK = "role_work";

export interface RoleState {
  /** What the student is writing now. */
  draft: Answers;
  /** The text that Nova read last, to notice a review of unchanged work. */
  reviewed?: Answers;
  /** Marks what steps 1 to 4 held at that review. When they change, the same answers may be read again. */
  reviewedWith?: string;
  /** The last accepted work. Missing until the role is done. */
  answers?: Answers;
  notes?: Notes;
  message?: string;
  /** "nova" for a real review, "basic" when no AI service could read it. */
  reviewedBy?: "nova" | "basic";
  /** Full reviews that asked for changes. */
  tries?: number;
  /** True when the student moved on with some notes left open. */
  openNotes?: boolean;
  doneAt?: Date | string;
  liked?: boolean;
}

interface RoleWorkDoc {
  _id: string;
  userId: string;
  problemId: string;
  roles: Record<string, RoleState>;
  createdAt: Date;
  updatedAt: Date;
}

export interface ProductFacts {
  title: string;
  problem: string;
  goal: string;
  users: string[];
  features: string[];
  screens: string[];
  parts: string[];
}

export interface RolesView {
  /** The first of steps 1 to 4 that has nothing saved, or null. */
  missingStep: number | null;
  facts: ProductFacts;
  roles: Record<string, RoleState>;
  doneCount: number;
  finished: boolean;
}

const text = (value: unknown, max = 600) =>
  typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

/** Saved steps hold plain texts or small objects with a name. */
const names = (value: unknown, max: number) =>
  (Array.isArray(value) ? value : [])
    .map((item) => text(typeof item === "object" && item ? item.name ?? item.title ?? item.screenName : item, 160))
    .filter(Boolean)
    .slice(0, max);

export function readFacts(title: string, problem: string, phases: Document | undefined): ProductFacts {
  const design = phases?.design ?? {};
  const plan = phases?.plan ?? {};
  return {
    title,
    problem: text(problem, 900),
    goal: text(design.productGoal),
    users: [...names(design.selectedUsers, 6), text(design.customUserRole, 160)].filter(Boolean),
    features: names(design.v1Features, 8),
    screens: names(design.screens, 10),
    parts: names(plan.modules, 10),
  };
}

export function firstMissingStep(phases: Document | undefined): number | null {
  const index = ["discover", "research", "design", "plan"].findIndex((name) => {
    const saved = phases?.[name];
    if (!saved || typeof saved !== "object") return true;
    return saved.completed !== true && Object.keys(saved).filter((key) => key !== "completed").length === 0;
  });
  return index === -1 ? null : index + 1;
}

const workId = (userId: string, problemId: string) => `${userId}:${problemId}`;
const collection = (db: Db) => db.collection<RoleWorkDoc>(ROLE_WORK);

async function loadStates(project: OpenProject): Promise<Record<string, RoleState>> {
  const doc = await collection(project.db).findOne({ _id: workId(project.userId, project.problemId) });
  return doc?.roles ?? {};
}

export const countDone = (roles: Record<string, RoleState> | undefined) =>
  ROLES.filter((role) => roles?.[role.id]?.doneAt).length;

export async function loadFacts(project: OpenProject): Promise<ProductFacts> {
  const problem = await findProblem(project.db, project.problemId);
  return readFacts(problem?.title ?? "Your product", problem?.problemStatement ?? "", project.journey?.phases);
}

export async function loadRoles(project: OpenProject): Promise<RolesView> {
  const [roles, facts] = await Promise.all([loadStates(project), loadFacts(project)]);
  const doneCount = countDone(roles);
  return {
    missingStep: firstMissingStep(project.journey?.phases),
    facts,
    roles,
    doneCount,
    finished: doneCount === ROLE_COUNT,
  };
}

/** Whether a student has finished every role, by our own record. */
export async function hasFinishedRoles(db: Db, userIds: string[], problemId: string): Promise<boolean> {
  const docs = await collection(db).find({ userId: { $in: userIds }, problemId }).toArray();
  return docs.some((doc) => countDone(doc.roles) === ROLE_COUNT);
}

/** The accepted work of one or more projects, by problem id. */
export async function loadRoleWork(
  db: Db,
  userIds: string[]
): Promise<Map<string, Record<string, RoleState>>> {
  const docs = await collection(db).find({ userId: { $in: userIds } }).toArray();
  return new Map(docs.map((doc) => [doc.problemId, doc.roles ?? {}]));
}

export function readAnswers(role: Role, value: unknown): Answers {
  const given = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(
    role.questions.map(({ id }) => [
      id,
      typeof given[id] === "string" ? redactSecrets(given[id].trim().slice(0, MAX_ANSWER)) : "",
    ])
  );
}

async function store(project: OpenProject, roleId: string, fields: Partial<RoleState>): Promise<void> {
  const now = new Date();
  await collection(project.db).updateOne(
    { _id: workId(project.userId, project.problemId) },
    {
      $set: {
        userId: project.userId,
        problemId: project.problemId,
        ...Object.fromEntries(Object.entries(fields).map(([key, value]) => [`roles.${roleId}.${key}`, value])),
        updatedAt: now,
      },
      $setOnInsert: { createdAt: now },
    },
    { upsert: true }
  );
}

export type SaveResult = { state: RoleState; note?: string } | { problem: string; status: number };

async function openRole(project: OpenProject, roleId: unknown) {
  const role = findRole(roleId);
  if (!role) return { problem: "This role doesn't exist.", status: 404 };
  if (firstMissingStep(project.journey?.phases)) {
    return { problem: "Finish steps 1 to 4 of this project first.", status: 409 };
  }
  const roles = await loadStates(project);
  if (!isRoleOpen(role, (id) => Boolean(roles[id]?.doneAt))) {
    return { problem: "Finish the roles of the stage before this one first.", status: 409 };
  }
  return { role, roles, state: roles[role.id] ?? { draft: {} } };
}

export async function saveDraft(project: OpenProject, roleId: unknown, given: unknown): Promise<SaveResult> {
  const open = await openRole(project, roleId);
  if ("problem" in open) return open as { problem: string; status: number };
  const draft = readAnswers(open.role, given);
  await store(project, open.role.id, { draft });
  return { state: { ...open.state, draft } };
}

export async function saveLiked(project: OpenProject, roleId: unknown, liked: boolean): Promise<SaveResult> {
  const open = await openRole(project, roleId);
  if ("problem" in open) return open as { problem: string; status: number };
  if (!open.state.doneAt) return { problem: "Finish this role first.", status: 409 };
  await store(project, open.role.id, { liked });
  return { state: { ...open.state, liked } };
}

/** Reviews the work of one role and marks the role as done when it is good enough. */
export async function reviewRole(project: OpenProject, roleId: unknown, given: unknown): Promise<SaveResult> {
  const open = await openRole(project, roleId);
  if ("problem" in open) return open as { problem: string; status: number };
  const { role, roles, state } = open;
  const draft = readAnswers(role, given);

  const facts = await loadFacts(project);
  const findings = readFindings(project.journey?.phases);
  const reviewedWith = createHash("sha256").update(`${describeProduct(facts)}\n${findings}`).digest("hex").slice(0, 16);

  const unchanged =
    state.reviewed &&
    state.reviewedWith === reviewedWith &&
    role.questions.every(({ id }) => draft[id] === state.reviewed![id]);
  if (unchanged && Object.values(state.notes ?? {}).some((note) => !note.ok)) {
    return { state: { ...state, draft }, note: "Nothing has changed since the last review. Look at the notes and improve those answers first." };
  }

  const plain = findPlainProblems(role, draft);
  if (Object.keys(plain).length > 0) {
    const fields = { draft, notes: plain, message: "Almost there. Look at the notes below your answers." };
    await store(project, role.id, fields);
    return { state: { ...state, ...fields } };
  }

  const earlier = role.uses.flatMap((id) => {
    const answers = roles[id]?.answers;
    return answers ? [{ role: findRole(id)!.name, answers: Object.values(answers).map((item) => item.slice(0, 500)) }] : [];
  });
  const review = await askForJson({
    db: project.db,
    userId: project.userId,
    problemId: project.problemId,
    capability: "role_review",
    ...reviewMessages(role, facts, draft, earlier, findings),
    maxTokens: 1800,
    parse: (value) => readReview(role, value),
  });

  const notes: Notes =
    review?.notes ??
    Object.fromEntries(role.questions.map(({ id }) => [id, { ok: true, text: "Complete." }]));
  const allGood = Object.values(notes).every((note) => note.ok);
  const tries = (state.tries ?? 0) + (allGood ? 0 : 1);
  // Work that was accepted before is never replaced by weaker work.
  const movesOn = !allGood && !state.doneAt && tries >= TRIES_BEFORE_MOVING_ON;
  const fields: Partial<RoleState> = {
    draft,
    ...(review ? { reviewed: draft, reviewedWith } : {}),
    notes,
    message: review
      ? review.message
      : "Nova couldn't read this right now, so we only checked that every answer is complete. You can ask for a review again later.",
    reviewedBy: review ? "nova" : "basic",
    tries,
    ...(allGood || movesOn
      ? { answers: draft, openNotes: movesOn, doneAt: state.doneAt ?? new Date() }
      : {}),
  };
  await store(project, role.id, fields);

  const next = { ...state, ...fields } as RoleState;
  if (next.doneAt && countDone({ ...roles, [role.id]: next }) === ROLE_COUNT) {
    await project.db
      .collection("user_journeys")
      .updateOne(
        { userId: project.userId, problemId: project.problemId },
        { $set: { "phases.build": { status: "completed", completed: true, roles: ROLE_COUNT }, updatedAt: new Date() } }
      );
  }
  return { state: next };
}

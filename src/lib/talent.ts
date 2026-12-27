import { ObjectId, type Db } from "mongodb";
import { EmailService } from "@backend/services/email.service";
import { loadProjects, loadSharedWork, shareState, toPublicPerson, webLink, type PortfolioProject } from "@/lib/portfolio";
import { DOMAINS, type DomainKey } from "@/lib/problemLibraryData";
import {
  levelFor,
  MAX_ANSWER,
  MAX_PRODUCTS_PER_CHECK,
  MIN_ANSWER,
  PASS_MARK,
  REVIEW_QUESTIONS,
  STARTUP_READY_PRODUCTS,
  type TalentLevel,
} from "@/lib/talentRules";

/**
 * The quality check and the list for startups. A student asks for a check of
 * confirmed products in one domain, a person marks each product, and a startup
 * sees the student only after the student agrees.
 */

const REVIEWS = "talent_reviews";
const RECRUITERS = "recruiter_access";

interface ReviewProduct {
  problemId: string;
  title: string;
  liveUrl: string | null;
  score: number | null;
}

export interface ReviewDoc {
  _id?: ObjectId;
  userId: string;
  domain: DomainKey;
  status: "waiting" | "done";
  products: ReviewProduct[];
  videoUrl: string;
  answers: string[];
  note: string | null;
  submittedAt: Date;
  reviewedAt: Date | null;
  reviewedBy: string | null;
}

interface RecruiterDoc {
  userId: string; // the recruiter's email
  status: "waiting" | "approved" | "declined";
  requestedAt: Date;
  decidedAt: Date | null;
  decidedBy: string | null;
}

export type Outcome<T = object> = ({ ok: true } & T) | { ok: false; status: number; error: string };
const refuse = (status: number, error: string) => ({ ok: false as const, status, error });

const reviews = (db: Db) => db.collection<ReviewDoc>(REVIEWS);

const toReview = (doc: ReviewDoc) => ({
  id: String(doc._id),
  domain: doc.domain,
  domainName: DOMAINS[doc.domain],
  status: doc.status,
  products: doc.products,
  videoUrl: doc.videoUrl,
  answers: doc.answers,
  note: doc.note,
  submittedAt: doc.submittedAt.toISOString(),
  reviewedAt: doc.reviewedAt?.toISOString() ?? null,
});
export type Review = ReturnType<typeof toReview>;

/** Passed products with their domain and best mark. */
function passedProducts(docs: ReviewDoc[]) {
  const passed = new Map<string, { domain: DomainKey; score: number }>();
  for (const doc of docs) {
    for (const { problemId, score } of doc.products) {
      if (doc.status !== "done" || score === null || score < PASS_MARK) continue;
      if (score > (passed.get(problemId)?.score ?? 0)) passed.set(problemId, { domain: doc.domain, score });
    }
  }
  return passed;
}

const levelOf = (passed: ReturnType<typeof passedProducts>): TalentLevel =>
  levelFor([...passed].map(([id, item]) => [id, item.domain]));

/* ---------- Student ---------- */

export interface DomainProgress {
  domain: DomainKey;
  name: string;
  confirmed: number;
  passed: number;
  /** Confirmed products that haven't passed yet. */
  open: { problemId: string; title: string }[];
  waiting: boolean;
  canAsk: boolean;
}

function domainProgress(projects: PortfolioProject[], docs: ReviewDoc[]): DomainProgress[] {
  const passed = passedProducts(docs);
  const byDomain = new Map<DomainKey, PortfolioProject[]>();
  for (const project of projects) {
    if (!project.confirmed || !project.domain) continue;
    byDomain.set(project.domain, [...(byDomain.get(project.domain) ?? []), project]);
  }
  return [...byDomain].map(([domain, items]) => {
    const open = items
      .filter((item) => !passed.has(item.problemId))
      .slice(0, MAX_PRODUCTS_PER_CHECK)
      .map(({ problemId, title }) => ({ problemId, title }));
    const waiting = docs.some((doc) => doc.domain === domain && doc.status === "waiting");
    return {
      domain,
      name: DOMAINS[domain],
      confirmed: items.length,
      passed: items.length - items.filter((item) => !passed.has(item.problemId)).length,
      open,
      waiting,
      canAsk: !waiting && open.length > 0 && items.length >= STARTUP_READY_PRODUCTS,
    };
  });
}

export async function getTalentStatus(db: Db, userIds: string[]) {
  const [projects, docs, profile] = await Promise.all([
    loadProjects(db, userIds),
    reviews(db).find({ userId: { $in: userIds } }).sort({ submittedAt: -1 }).toArray(),
    db.collection("user_profiles").findOne({ userId: { $in: userIds } }),
  ]);
  return {
    level: levelOf(passedProducts(docs)),
    passed: passedProducts(docs).size,
    consent: profile?.startupConsent === true,
    domains: domainProgress(projects, docs),
    reviews: docs.slice(0, 20).map(toReview),
  };
}
export type TalentStatus = Awaited<ReturnType<typeof getTalentStatus>>;

export async function askForReview(
  db: Db,
  identity: { userIds: string[]; primaryUserId: string },
  input: { domain?: unknown; videoUrl?: unknown; answers?: unknown }
): Promise<Outcome> {
  const [projects, docs] = await Promise.all([
    loadProjects(db, identity.userIds),
    reviews(db).find({ userId: { $in: identity.userIds } }).toArray(),
  ]);
  const progress = domainProgress(projects, docs).find((item) => item.domain === input.domain);
  if (progress?.waiting) return refuse(409, "A check for this domain is already waiting.");
  if (!progress?.canAsk) {
    return refuse(400, `You need ${STARTUP_READY_PRODUCTS} confirmed products in this domain first.`);
  }
  const videoUrl = webLink(input.videoUrl);
  if (!videoUrl?.startsWith("https://")) {
    return refuse(400, "Add the link to your video. It must start with https://.");
  }
  const answers = REVIEW_QUESTIONS.map((_, index) =>
    String((Array.isArray(input.answers) && input.answers[index]) || "").trim().slice(0, MAX_ANSWER)
  );
  if (answers.some((answer) => answer.length < MIN_ANSWER)) {
    return refuse(400, `Answer all three questions with at least ${MIN_ANSWER} characters each.`);
  }

  await reviews(db).insertOne({
    userId: identity.primaryUserId,
    domain: progress.domain,
    status: "waiting",
    products: progress.open.map(({ problemId, title }) => {
      const project = projects.find((item) => item.problemId === problemId);
      return {
        problemId,
        title,
        liveUrl: project?.liveUrl ?? null,
        score: null,
      };
    }),
    videoUrl,
    answers,
    note: null,
    submittedAt: new Date(),
    reviewedAt: null,
    reviewedBy: null,
  });
  return { ok: true };
}

/** A student can agree only after passing, and can take the agreement back at any time. */
export async function setStartupConsent(db: Db, userIds: string[], agree: boolean): Promise<Outcome> {
  if (agree) {
    const docs = await reviews(db).find({ userId: { $in: userIds } }).toArray();
    if (levelOf(passedProducts(docs)) === "none") {
      return refuse(400, "You can share your profile after two products in one domain pass the check.");
    }
  }
  const result = await db
    .collection("user_profiles")
    .updateOne(
      { userId: { $in: userIds } },
      { $set: { startupConsent: agree, startupConsentAt: new Date(), updatedAt: new Date() } }
    );
  return result.matchedCount ? { ok: true } : refuse(404, "Complete your profile first.");
}

/* ---------- Admin ---------- */

export async function listReviews(
  db: Db,
  params: { status?: "waiting" | "done"; skip: number; pageSize: number }
) {
  const filter = params.status ? { status: params.status } : {};
  const [docs, total] = await Promise.all([
    reviews(db)
      .find(filter)
      .sort({ submittedAt: params.status === "waiting" ? 1 : -1 })
      .skip(params.skip)
      .limit(params.pageSize)
      .toArray(),
    reviews(db).countDocuments(filter),
  ]);
  return { items: docs.map((doc) => ({ ...toReview(doc), email: doc.userId })), total };
}

export async function markReview(
  db: Db,
  input: { id: string; scores: unknown; note: unknown; adminEmail: string }
): Promise<Outcome<{ emailed: boolean }>> {
  if (!ObjectId.isValid(input.id)) return refuse(404, "Check not found.");
  const _id = new ObjectId(input.id);
  const doc = await reviews(db).findOne({ _id });
  if (!doc) return refuse(404, "Check not found.");

  const scores = (input.scores && typeof input.scores === "object" ? input.scores : {}) as Record<string, unknown>;
  const products = doc.products.map((product) => ({ ...product, score: Number(scores[product.problemId]) }));
  const valid = (score: unknown) => Number.isInteger(score) && Number(score) >= 0 && Number(score) <= 100;
  if (doc.products.some((product) => typeof scores[product.problemId] !== "number") || products.some((p) => !valid(p.score))) {
    return refuse(400, "Give every product a whole number from 0 to 100.");
  }
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 4000) : "";
  if (products.some((product) => product.score < PASS_MARK) && note.length < 20) {
    return refuse(400, "Tell the student what to fix, because a product is below the pass mark.");
  }

  // Two admins can't mark the same check: the second one finds it already done.
  const saved = await reviews(db).updateOne(
    { _id, status: "waiting" },
    { $set: { status: "done", products, note: note || null, reviewedAt: new Date(), reviewedBy: input.adminEmail } }
  );
  if (!saved.matchedCount) return refuse(409, "This check is already marked.");

  try {
    await EmailService.sendNotice(doc.userId, {
      subject: "Your work has been marked",
      lines: [
        ...products.map(
          ({ title, score }) => `${title}: ${score} out of 100${score >= PASS_MARK ? ", passed" : ""}`
        ),
        ...(note ? [note] : []),
        products.some(({ score }) => score < PASS_MARK)
          ? `The pass mark is ${PASS_MARK}. Fix what we noted and ask for another check whenever you're ready.`
          : "In your portfolio you can now decide whether startups may see your profile.",
      ],
      action: { label: "Open my portfolio", path: "/dashboard/portfolio" },
    });
    return { ok: true, emailed: true };
  } catch {
    return { ok: true, emailed: false };
  }
}

/**
 * The student's work in every role, for one product of a check. A recruiter may
 * open it only while the student agrees and only for a product that passed.
 */
export async function loadReviewedWork(
  db: Db,
  input: { reviewId: string; problemId: string; forRecruiter: boolean }
) {
  if (!ObjectId.isValid(input.reviewId)) return null;
  const review = await reviews(db).findOne({ _id: new ObjectId(input.reviewId) });
  const product = review?.products.find((item) => item.problemId === input.problemId);
  if (!review || !product) return null;
  if (input.forRecruiter) {
    const profile = await db.collection("user_profiles").findOne({ userId: review.userId, startupConsent: true });
    if (!profile || review.status !== "done" || (product.score ?? 0) < PASS_MARK) return null;
  }
  return loadSharedWork(db, review.userId, product.problemId);
}

/* ---------- Recruiters ---------- */

const recruiters = (db: Db) => db.collection<RecruiterDoc>(RECRUITERS);

/** Opening the recruiter page asks for access. An admin decides once. */
export async function getRecruiterAccess(db: Db, email: string): Promise<RecruiterDoc["status"]> {
  const userId = email.trim().toLowerCase();
  const existing = await recruiters(db).findOne({ userId });
  if (existing) return existing.status;
  await recruiters(db).updateOne(
    { userId },
    { $setOnInsert: { status: "waiting", requestedAt: new Date(), decidedAt: null, decidedBy: null } },
    { upsert: true }
  );
  return "waiting";
}

export async function listRecruiters(db: Db) {
  const docs = await recruiters(db).find({}).sort({ requestedAt: -1 }).limit(200).toArray();
  const profiles = await db
    .collection("user_profiles")
    .find({ userId: { $in: docs.map((doc) => doc.userId) } })
    .toArray();
  return docs.map((doc) => {
    const profile = profiles.find((item) => item.userId === doc.userId);
    return {
      email: doc.userId,
      name: String(profile?.fullName || ""),
      company: String(profile?.company || ""),
      designation: String(profile?.designation || ""),
      status: doc.status,
      requestedAt: doc.requestedAt.toISOString(),
    };
  });
}

export async function decideRecruiter(
  db: Db,
  input: { email: unknown; approve: unknown; adminEmail: string }
): Promise<Outcome<{ emailed: boolean }>> {
  if (typeof input.email !== "string" || typeof input.approve !== "boolean") {
    return refuse(400, "Choose a recruiter and a decision.");
  }
  const userId = input.email.trim().toLowerCase();
  const result = await recruiters(db).updateOne(
    { userId },
    {
      $set: {
        status: input.approve ? "approved" : "declined",
        decidedAt: new Date(),
        decidedBy: input.adminEmail,
      },
    }
  );
  if (!result.matchedCount) return refuse(404, "Recruiter not found.");
  if (!input.approve) return { ok: true, emailed: false };
  try {
    await EmailService.sendNotice(userId, {
      subject: "Your recruiter account is approved",
      lines: ["You can now see students who passed our quality check and agreed to share their profile."],
      action: { label: "See students", path: "/recruiter" },
    });
    return { ok: true, emailed: true };
  } catch {
    return { ok: true, emailed: false };
  }
}

/** Students who passed and agreed. Top Builders come first. */
export async function listStudentsForStartups(db: Db) {
  const profiles = await db
    .collection("user_profiles")
    .find({ startupConsent: true })
    .limit(500)
    .toArray();
  const docs = await reviews(db)
    .find({ userId: { $in: profiles.map((profile) => String(profile.userId)) }, status: "done" })
    .toArray();

  return profiles
    .flatMap((profile) => {
      const email = String(profile.userId);
      const mine = docs.filter((doc) => doc.userId === email);
      const passed = passedProducts(mine);
      const level = levelOf(passed);
      if (level === "none") return [];
      const products = [...passed]
        .map(([problemId, { domain, score }]) => {
          const review = mine.filter((doc) => doc.products.some((item) => item.problemId === problemId)).at(-1)!;
          const latest = review.products.find((item) => item.problemId === problemId)!;
          return {
            title: latest.title,
            domain: DOMAINS[domain],
            score,
            liveUrl: latest.liveUrl,
            workPath: `/work/${review._id}/${problemId}`,
          };
        })
        .sort((a, b) => b.score - a.score);
      return [
        {
          ...toPublicPerson(profile),
          email,
          portfolioPath: shareState(profile).path,
          level,
          products,
          domains: [...new Set(products.map((product) => product.domain))],
          average: Math.round(products.reduce((sum, item) => sum + item.score, 0) / products.length),
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(b.level === "top_builder") - Number(a.level === "top_builder") ||
        b.products.length - a.products.length ||
        b.average - a.average
    );
}
export type StartupStudent = Awaited<ReturnType<typeof listStudentsForStartups>>[number];

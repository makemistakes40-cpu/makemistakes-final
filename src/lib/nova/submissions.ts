import { Db } from "mongodb";
import type {
  NovaImplementationStep,
  NovaStepEvidence,
  NovaStepReviewStatus,
} from "@/lib/nova/implementationPlan";
import { reviewNovaStepEvidence } from "@/lib/nova/review";
import type { NovaReviewVerdict } from "@/lib/nova/review";

/** MongoDB collection that stores the full submission history for a mission. */
export const SUBMISSION_COLLECTION = "nova_mission_submissions";

export interface MissionSubmissionRecord {
  _id: string;
  userId: string;
  problemId: string;
  conversationId: string;
  stepId: string;
  /** Monotonic per-step revision, starting at 1. Preserves history. */
  revision: number;
  evidence: NovaStepEvidence;
  reviewStatus: NovaStepReviewStatus;
  feedback: string;
  matchedCriteria: string[];
  missingCriteria: string[];
  submittedAt: string;
}

/** Evaluate a submission against a mission's acceptance criteria using the established review engine. */
export function evaluateSubmission(
  step: NovaImplementationStep,
  evidence: NovaStepEvidence
): NovaReviewVerdict {
  return reviewNovaStepEvidence(step, evidence);
}

/** Compute the next revision number for a step (1-based, never reused). */
export async function nextSubmissionRevision(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string
): Promise<number> {
  const collection = db.collection<MissionSubmissionRecord>(SUBMISSION_COLLECTION);
  const latest = await collection
    .find({ userId, problemId, conversationId, stepId })
    .sort({ revision: -1 })
    .limit(1)
    .next();
  return latest ? latest.revision + 1 : 1;
}

/**
 * Persist a submission and its server review. Each submission is stored as its
 * own document (history is preserved; a resubmission never overwrites a prior
 * review). Returns the stored record.
 */
const MAX_CONCURRENT_ATTEMPTS = 5;

/**
 * Persist a submission and its server review. Each submission is stored as its
 * own document (history is preserved; a resubmission never overwrites a prior
 * review). Returns the stored record.
 *
 * Concurrent submissions for the same mission are handled safely: the revision
 * is computed from the latest stored record, and if two requests race and both
 * pick the same revision, the duplicate-key insert is retried with a freshly
 * computed revision. The unique `_id` (which embeds the revision) guarantees a
 * losing request can never silently overwrite another submission.
 */
export async function persistMissionSubmission(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string,
  evidence: NovaStepEvidence,
  verdict: NovaReviewVerdict
): Promise<MissionSubmissionRecord> {
  let lastDuplicateKeyError: unknown;

  for (let attempt = 0; attempt < MAX_CONCURRENT_ATTEMPTS; attempt++) {
    const revision = await nextSubmissionRevision(db, userId, problemId, conversationId, stepId);
    const record: MissionSubmissionRecord = {
      _id: `${userId}::${problemId}::${conversationId}::${stepId}::r${revision}`,
      userId,
      problemId,
      conversationId,
      stepId,
      revision,
      evidence,
      reviewStatus: verdict.reviewStatus,
      feedback: verdict.feedback,
      matchedCriteria: verdict.matchedCriteria,
      missingCriteria: verdict.missingCriteria,
      submittedAt: evidence.submittedAt,
    };

    try {
      await db.collection<MissionSubmissionRecord>(SUBMISSION_COLLECTION).insertOne(record);
      return record;
    } catch (err) {
      // E11000 = duplicate key: another concurrent submission claimed this
      // revision first. Recompute and retry with the next revision.
      if ((err as { code?: number })?.code === 11000) {
        lastDuplicateKeyError = err;
        continue;
      }
      throw err;
    }
  }

  throw lastDuplicateKeyError ??
    new Error("Could not persist submission after " + MAX_CONCURRENT_ATTEMPTS + " attempts");
}

/** Fetch the full submission history for a mission, newest first. */
export async function getMissionSubmissionHistory(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string
): Promise<MissionSubmissionRecord[]> {
  return db
    .collection<MissionSubmissionRecord>(SUBMISSION_COLLECTION)
    .find({ userId, problemId, conversationId, stepId })
    .sort({ revision: -1 })
    .toArray();
}

/** Fetch the most recent submission for a mission, or null. */
export async function getLatestMissionSubmission(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string
): Promise<MissionSubmissionRecord | null> {
  return (
    (await db
      .collection<MissionSubmissionRecord>(SUBMISSION_COLLECTION)
      .find({ userId, problemId, conversationId, stepId })
      .sort({ revision: -1 })
      .limit(1)
      .next()) || null
  );
}

/**
 * Record the server-authoritative review verdict onto the latest submission for
 * a mission. Only the newest revision's review fields are updated, so the full
 * history is preserved (older submissions keep their original reviews).
 * Returns the updated record, or null when no submission exists yet.
 */
export async function updateMissionSubmissionReview(
  db: Db,
  userId: string,
  problemId: string,
  conversationId: string,
  stepId: string,
  verdict: NovaReviewVerdict
): Promise<MissionSubmissionRecord | null> {
  const latest = await getLatestMissionSubmission(db, userId, problemId, conversationId, stepId);
  if (!latest) return null;
  await db.collection<MissionSubmissionRecord>(SUBMISSION_COLLECTION).updateOne(
    { _id: latest._id },
    {
      $set: {
        reviewStatus: verdict.reviewStatus,
        feedback: verdict.feedback,
        matchedCriteria: verdict.matchedCriteria,
        missingCriteria: verdict.missingCriteria,
      },
    }
  );
  return {
    ...latest,
    reviewStatus: verdict.reviewStatus,
    feedback: verdict.feedback,
    matchedCriteria: verdict.matchedCriteria,
    missingCriteria: verdict.missingCriteria,
  };
}

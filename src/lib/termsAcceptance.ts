import { getDb } from "@/lib/mongodb";
import { getLegalDocumentBySlug } from "@/lib/legalConfig";

export const TERMS_ACCEPTANCE_COLLECTION = "terms_acceptances";

/**
 * Keeps proof of which version of the terms and privacy policy someone accepted
 * and when. Accepting the same version again keeps the first date.
 */
export async function recordTermsAcceptance(
  emailInput: string,
  source: "student_signup" | "recruiter_signup" | "google"
): Promise<void> {
  const userId = emailInput.trim().toLowerCase();
  const terms = getLegalDocumentBySlug("terms-and-conditions")?.version ?? "1.0";
  const privacy = getLegalDocumentBySlug("privacy-policy")?.version ?? "1.0";
  const db = await getDb();
  await db
    .collection<{ _id: string }>(TERMS_ACCEPTANCE_COLLECTION)
    .updateOne(
      { _id: `${userId}|${terms}|${privacy}` },
      { $setOnInsert: { userId, terms, privacy, source, acceptedAt: new Date() } },
      { upsert: true }
    );
}

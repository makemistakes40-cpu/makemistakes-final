import { getDb } from "@/lib/mongodb";

/**
 * Stores the company details a recruiter gave at sign-up. Called only after the
 * email is verified. The account already exists by then, so a failure here is
 * logged rather than blocking the sign-in.
 */
export async function saveRecruiterProfile(
  emailInput: string,
  profile: {
    name?: string | null;
    company?: string | null;
    designation?: string | null;
    phone?: string | null;
  }
): Promise<void> {
  const email = emailInput.trim().toLowerCase();
  const now = new Date();
  try {
    const db = await getDb();
    await db.collection("user_profiles").updateOne(
      { userId: email },
      {
        $set: {
          fullName: profile.name || "",
          company: profile.company || "",
          designation: profile.designation || "",
          phone: profile.phone || "",
          whoAreYouRole: "Recruiter",
          updatedAt: now,
        },
        $setOnInsert: { email, username: email.split("@")[0], createdAt: now },
      },
      { upsert: true }
    );
  } catch (error) {
    console.error("Failed to save recruiter details:", error);
  }
}

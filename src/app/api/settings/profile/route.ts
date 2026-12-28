import { NextResponse } from "next/server";
import { getDb } from "@/lib/mongodb";
import { getAuthSession } from "@/lib/authSession";
import { applyNoStoreHeaders } from "@/lib/cacheHeaders";
import { normalizeIndianMobile } from "@/lib/personalDetails";

/** The longest text each field can hold, and what the form calls it. */
const TEXT_FIELDS = {
  fullName: [120, "Full name"],
  username: [60, "Username"],
  bio: [1000, "Bio"],
  location: [120, "Location"],
  website: [300, "Website"],
  github: [300, "GitHub"],
  twitter: [300, "Twitter"],
  linkedin: [300, "LinkedIn"],
  avatarUrl: [2000, "Picture link"],
} as const;

type TextField = keyof typeof TEXT_FIELDS;

function readTextFields(profile: Record<string, unknown>) {
  const fields = {} as Record<TextField, string>;
  for (const [key, [max, label]] of Object.entries(TEXT_FIELDS) as [TextField, readonly [number, string]][]) {
    const value = profile[key];
    fields[key] = typeof value === "string" ? value.trim() : "";
    if (fields[key].length > max) return { fields, error: `${label} can be at most ${max} characters.` };
  }
  return { fields, error: null };
}

export async function GET(req: Request) {
  try {
    if (!process.env.DATABASE_URL) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "DATABASE_URL is not configured" },
          { status: 500 }
        )
      );
    }

    const session = await getAuthSession(req);
    if (!session) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "Unauthorized. Authentication session required." },
          { status: 401 }
        )
      );
    }

    const authIdentifiers: string[] = [];
    if (session.email?.trim()) {
      authIdentifiers.push(session.email.trim().toLowerCase());
    }
    if (session.userId?.trim() && !authIdentifiers.includes(session.userId.trim())) {
      authIdentifiers.push(session.userId.trim());
    }

    const primaryUserId = authIdentifiers[0] || session.userId;
    const userFilter = authIdentifiers.length === 1
      ? { userId: authIdentifiers[0] }
      : { userId: { $in: authIdentifiers } };

    const db = await getDb();
    const collection = db.collection("user_profiles");
    const profileDoc = await collection.findOne(userFilter);

    if (!profileDoc) {
      const defaultEmail = session.email || "";
      const defaultUsername = defaultEmail.includes("@")
        ? defaultEmail.split("@")[0]
        : primaryUserId;

      return applyNoStoreHeaders(
        NextResponse.json({
        exists: false,
        profile: {
          fullName: "",
          username: defaultUsername,
          bio: "",
          email: defaultEmail,
          location: "",
          website: "",
          github: "",
          twitter: "",
          linkedin: "",
          avatarUrl: "",
          phone: "",
        },
      })
    );
  }

  const { _id, ...rest } = profileDoc;
  return applyNoStoreHeaders(
    NextResponse.json({
      exists: true,
      profile: { ...rest, email: session.email },
    })
  );
} catch (err: unknown) {
  console.error("Error in GET /api/settings/profile:", err);
  return applyNoStoreHeaders(
    NextResponse.json(
      { error: "Your profile could not be loaded. Please try again." },
      { status: 500 }
    )
  );
}
}

export async function POST(req: Request) {
  try {
    if (!process.env.DATABASE_URL) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "DATABASE_URL is not configured" },
          { status: 500 }
        )
      );
    }

    const session = await getAuthSession(req);
    if (!session) {
      return applyNoStoreHeaders(
        NextResponse.json(
          { error: "Unauthorized. Authentication session required." },
          { status: 401 }
        )
      );
    }

    const authIdentifiers: string[] = [];
    if (session.email?.trim()) {
      authIdentifiers.push(session.email.trim().toLowerCase());
    }
    if (session.userId?.trim() && !authIdentifiers.includes(session.userId.trim())) {
      authIdentifiers.push(session.userId.trim());
    }

    // Authoritative identity derived strictly from session
    const primaryUserId = authIdentifiers[0] || session.userId;
    const userFilter = authIdentifiers.length === 1
      ? { userId: authIdentifiers[0] }
      : { userId: { $in: authIdentifiers } };

    const body = await req.json().catch(() => ({}));
    const profile = body.profile && typeof body.profile === "object" ? body.profile : {};
    const { fields, error: fieldError } = readTextFields(profile);
    if (fieldError) {
      return applyNoStoreHeaders(NextResponse.json({ error: fieldError }, { status: 400 }));
    }

    const db = await getDb();
    const collection = db.collection("user_profiles");
    const now = new Date();

    // Read the existing profile before building the update so we never overwrite
    // a stored value with an empty/invalid one; only valid normalized values are
    // persisted for the contact number.
    const existing = await collection.findOne(userFilter);

    const normalizedPhone = normalizeIndianMobile(profile.phone);
    const phoneValue = normalizedPhone !== "" ? normalizedPhone : existing?.phone || "";

    const updatedData = {
      userId: primaryUserId,
      ...fields,
      // Always the account's own email, whatever the form sent.
      email: session.email,
      phone: phoneValue,
      updatedAt: now,
    };

    if (existing) {
      const isUnchanged =
        (existing.fullName || "") === updatedData.fullName &&
        (existing.username || "") === updatedData.username &&
        (existing.bio || "") === updatedData.bio &&
        (existing.email || "") === updatedData.email &&
        (existing.location || "") === updatedData.location &&
        (existing.website || "") === updatedData.website &&
        (existing.github || "") === updatedData.github &&
        (existing.twitter || "") === updatedData.twitter &&
        (existing.linkedin || "") === updatedData.linkedin &&
        (existing.avatarUrl || "") === updatedData.avatarUrl &&
        (existing.phone || "") === updatedData.phone;

      if (isUnchanged) {
        const { _id, ...rest } = existing;
        return applyNoStoreHeaders(
          NextResponse.json({
            success: true,
            userId: primaryUserId,
            profile: rest,
            updatedAt: existing.updatedAt || now,
            skippedWrite: true,
          })
        );
      }
    }

    await collection.updateOne(
      userFilter,
      {
        $set: updatedData,
        $setOnInsert: { createdAt: now },
      },
      { upsert: true }
    );

    return applyNoStoreHeaders(
      NextResponse.json({
        success: true,
        userId: primaryUserId,
        profile: updatedData,
        updatedAt: now,
      })
    );
  } catch (err: unknown) {
    console.error("Error in POST /api/settings/profile:", err);
    return applyNoStoreHeaders(
      NextResponse.json(
        { error: "Your profile could not be saved. Please try again." },
        { status: 500 }
      )
    );
  }
}

/**
 * The personal details every new account gives once, after verifying the email
 * and before choosing a plan. Shared by the form and the API so both apply the
 * same rules.
 */

export const PERSONAL_STATUSES = [
  { id: "student", label: "College student" },
  { id: "fresher", label: "Fresher" },
  { id: "working", label: "Working professional" },
] as const;

export type PersonalStatusId = (typeof PERSONAL_STATUSES)[number]["id"];

export interface PersonalDetails {
  fullName: string;
  phone: string;
  status: PersonalStatusId | "";
  college: string;
  graduationYear: string;
  city: string;
}

export type PersonalDetailsErrors = Partial<Record<keyof PersonalDetails, string>>;

export const EMPTY_PERSONAL_DETAILS: PersonalDetails = {
  fullName: "",
  phone: "",
  status: "",
  college: "",
  graduationYear: "",
  city: "",
};

const MAX_TEXT_LENGTH = 120;
const EARLIEST_GRADUATION_YEAR = 1970;
const GRADUATION_YEARS_AHEAD = 8;

/**
 * Accepts common Indian mobile formats and returns the 10-digit form, or ""
 * when the number isn't valid.
 */
export function normalizeIndianMobile(value: unknown): string {
  const cleaned = String(value ?? "").replace(/[\s\-()]/g, "");
  let n = cleaned;
  if (n.startsWith("+91")) n = n.slice(3);
  else if (n.startsWith("91") && n.length === 12) n = n.slice(2);
  else if (n.startsWith("0") && n.length === 11) n = n.slice(1);
  return /^[6-9]\d{9}$/.test(n) ? n : "";
}

/** College and graduation year are only asked of students and freshers. */
export function needsCollege(status: unknown): boolean {
  return status === "student" || status === "fresher";
}

export function personalStatusLabel(status: unknown): string {
  return PERSONAL_STATUSES.find((item) => item.id === status)?.label ?? "";
}

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function validatePersonalDetails(
  input: unknown,
  currentYear = new Date().getFullYear()
): { details: PersonalDetails; errors: PersonalDetailsErrors } {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const errors: PersonalDetailsErrors = {};

  const status = PERSONAL_STATUSES.find((item) => item.id === raw.status)?.id ?? "";
  const collegeNeeded = needsCollege(status);
  const details: PersonalDetails = {
    fullName: cleanText(raw.fullName),
    phone: normalizeIndianMobile(raw.phone),
    status,
    college: collegeNeeded ? cleanText(raw.college) : "",
    graduationYear: collegeNeeded ? String(raw.graduationYear ?? "").trim() : "",
    city: cleanText(raw.city),
  };

  if (details.fullName.length < 2) errors.fullName = "Enter your full name";
  else if (details.fullName.length > MAX_TEXT_LENGTH) errors.fullName = "This name is too long";

  if (!details.phone) errors.phone = "Enter a valid 10-digit Indian mobile number";
  if (!details.status) errors.status = "Choose the one that fits you";

  if (collegeNeeded) {
    if (details.college.length < 2) errors.college = "Enter your college or university";
    else if (details.college.length > MAX_TEXT_LENGTH) errors.college = "This name is too long";

    const year = /^\d{4}$/.test(details.graduationYear) ? Number(details.graduationYear) : 0;
    if (year < EARLIEST_GRADUATION_YEAR || year > currentYear + GRADUATION_YEARS_AHEAD) {
      errors.graduationYear = "Enter a valid year, like 2027";
    }
  }

  if (details.city.length < 2) errors.city = "Enter your city";
  else if (details.city.length > MAX_TEXT_LENGTH) errors.city = "This name is too long";

  return { details, errors };
}

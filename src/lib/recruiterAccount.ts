/**
 * Rules for recruiter accounts. Recruiters have their own login and sign-up
 * pages and must use an email address on their company's domain.
 */

export const RECRUITER_HOME_PATH = "/recruiter";
export const RECRUITER_LOGIN_PATH = "/auth/recruiter/login";
export const RECRUITER_SIGNUP_PATH = "/auth/recruiter/signup";

export const COMPANY_EMAIL_MESSAGE =
  "Use your company email. Gmail, Yahoo, Outlook and other personal emails aren't accepted.";

// Providers that use many country endings, such as yahoo.co.in.
const PERSONAL_PROVIDERS = /^(yahoo|ymail|hotmail|outlook|live|msn|gmx|yandex)\.(com|net|org|in|co|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/;

const PERSONAL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "rocketmail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "aol.com",
  "proton.me",
  "pm.me",
  "protonmail.com",
  "protonmail.ch",
  "tutanota.com",
  "tuta.io",
  "zoho.com",
  "zoho.in",
  "zohomail.com",
  "zohomail.in",
  "rediffmail.com",
  "rediff.com",
  "in.com",
  "mail.com",
  "email.com",
  "mail.ru",
  "fastmail.com",
  "hey.com",
  "duck.com",
  "qq.com",
  "163.com",
  "126.com",
  // Throwaway inboxes
  "mailinator.com",
  "guerrillamail.com",
  "10minutemail.com",
  "tempmail.com",
  "temp-mail.org",
  "yopmail.com",
  "trashmail.com",
  "sharklasers.com",
  "getnada.com",
  "maildrop.cc",
]);

const EMAIL_PATTERN = /^[^\s@]+@((?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,})$/;

/** True for a valid address that isn't on a personal or throwaway email service. */
export function isCompanyEmail(email: unknown): boolean {
  if (typeof email !== "string") return false;
  const domain = EMAIL_PATTERN.exec(email.trim().toLowerCase())?.[1];
  if (!domain) return false;
  return !PERSONAL_DOMAINS.has(domain) && !PERSONAL_PROVIDERS.test(domain);
}

export interface RecruiterDetails {
  company: string;
  designation: string;
  phone: string;
}

const MAX_TEXT_LENGTH = 120;

function cleanText(value: unknown): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
}

export function validateRecruiterDetails(input: unknown): {
  details: RecruiterDetails;
  errors: Partial<Record<keyof RecruiterDetails, string>>;
} {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const details: RecruiterDetails = {
    company: cleanText(raw.company),
    designation: cleanText(raw.designation),
    phone: cleanText(raw.phone),
  };
  const errors: Partial<Record<keyof RecruiterDetails, string>> = {};

  if (details.company.length < 2 || details.company.length > MAX_TEXT_LENGTH) {
    errors.company = "Enter your company name";
  }
  if (details.designation.length < 2 || details.designation.length > MAX_TEXT_LENGTH) {
    errors.designation = "Enter your job title";
  }
  // Recruiters may be outside India, so any international number is fine.
  const digits = details.phone.replace(/\D/g, "").length;
  if (!/^\+?[\d\s()-]+$/.test(details.phone) || digits < 8 || digits > 15) {
    errors.phone = "Enter a valid mobile number";
  }

  return { details, errors };
}

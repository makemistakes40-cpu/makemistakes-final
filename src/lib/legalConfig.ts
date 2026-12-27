export type LegalDocumentKey =
  | "privacy-policy"
  | "terms-and-conditions"
  | "refund-policy"
  | "cookie-policy"
  | "acceptable-use-policy"
  | "intellectual-property-policy"
  | "ai-usage-policy"
  | "grievance-redressal"
  | "data-deletion-policy";

export type LegalDocumentInfo = {
  slug: LegalDocumentKey;
  title: string;
  route: string;
  version: string;
  effectiveDate: string;
  lastUpdated: string;
};

/** Also the reply-to address on every email the site sends. */
export const SUPPORT_EMAIL = "support@makemistakes.in";

/**
 * Extra lines for the contact box on the legal pages, such as the name of the
 * grievance officer and the postal address. Add them once the business has decided
 * them; the pages show only what is listed here.
 */
export const LEGAL_CONTACT: { label: string; value: string }[] = [];

export const legalDocuments: LegalDocumentInfo[] = [
  {
    slug: "privacy-policy",
    title: "Privacy Policy",
    route: "/privacy-policy",
    version: "1.1",
    effectiveDate: "2026-12-27",
    lastUpdated: "2026-12-27",
  },
  {
    slug: "terms-and-conditions",
    title: "Terms & Conditions",
    route: "/terms-and-conditions",
    version: "1.1",
    effectiveDate: "2026-12-27",
    lastUpdated: "2026-12-27",
  },
  {
    slug: "refund-policy",
    title: "Refund & Cancellation Policy",
    route: "/refund-policy",
    version: "1.1",
    effectiveDate: "2026-12-27",
    lastUpdated: "2026-12-27",
  },
  {
    slug: "cookie-policy",
    title: "Cookie Policy",
    route: "/cookie-policy",
    version: "1.1",
    effectiveDate: "2026-12-27",
    lastUpdated: "2026-12-27",
  },
  {
    slug: "acceptable-use-policy",
    title: "Acceptable Use Policy",
    route: "/acceptable-use-policy",
    version: "1.0",
    effectiveDate: "2026-11-01",
    lastUpdated: "2026-11-01",
  },
  {
    slug: "intellectual-property-policy",
    title: "Intellectual Property Policy",
    route: "/intellectual-property-policy",
    version: "1.0",
    effectiveDate: "2026-11-01",
    lastUpdated: "2026-11-01",
  },
  {
    slug: "ai-usage-policy",
    title: "AI Usage Policy",
    route: "/ai-usage-policy",
    version: "1.1",
    effectiveDate: "2026-12-27",
    lastUpdated: "2026-12-27",
  },
  {
    slug: "grievance-redressal",
    title: "Grievance Redressal Policy",
    route: "/grievance-redressal",
    version: "1.1",
    effectiveDate: "2026-12-27",
    lastUpdated: "2026-12-27",
  },
  {
    slug: "data-deletion-policy",
    title: "Data Retention and Deletion Policy",
    route: "/data-deletion-policy",
    version: "1.1",
    effectiveDate: "2026-12-27",
    lastUpdated: "2026-12-27",
  },
];

export function getLegalDocumentBySlug(slug: string) {
  return legalDocuments.find((document) => document.slug === slug);
}

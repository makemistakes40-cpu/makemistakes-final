import LegalPage from "@/components/legal/LegalPage";

const sections = [
  {
    heading: "Introduction",
    paragraphs: [
      "MakeMistakes is a student-focused EdTech platform that helps learners create projects, manage assignments, and access AI-assisted learning workflows. This Privacy Policy explains which personal data is collected, why it is processed, the limited conditions under which it may be shared, and the choices students have regarding their privacy settings.",
      "This policy covers information about our users, prospective users, students, mentors, and administrators, including data submitted through account registration, assignment workflows, payments, support requests, and platform analytics. The policy should be read together with the Terms & Conditions and the applicable consent notices displayed during sign-up and at the point of subscription.",
      "If we start to collect a new kind of personal information, we will update this policy and, where the law requires it, ask for your consent first."
    ],
  },
  {
    heading: "Information We Collect",
    paragraphs: [
      "We may collect account details such as name, email address, contact information, profile settings, and authentication data required to access the platform. We also collect assignment-related content when a user creates, uploads, edits, or submits educational material, as well as metadata about project activity, file names, submission timestamps, and account roles.",
      "Technical information may include device type, operating system, browser version, IP address, session identifiers, error logs, telemetry data, referral sources, and interaction events seen through the product. Payment information is handled by authorized payment gateways and is not stored directly by MakeMistakes as card data unless explicitly supported by a secure payment integration.",
      "The sections below describe what the platform collects today."
    ],
  },
  {
    heading: "Account Information",
    paragraphs: [
      "When you register, we collect your email address, name, password (or a confirmation from Google that the email is yours), and whether you are a student or a recruiter. Recruiters also give their company, role and phone number. Passwords are stored only as a one-way hash, so nobody can read them."
    ],
  },
  {
    heading: "Assignment Information",
    paragraphs: [
      "Students may upload, generate, edit, or share assignment content as part of project work. This may include problem descriptions, project text, your work in each role, links, notes, images, and files processed by educational tools. Student content remains the property of the student who created it, subject to the limited rights required to host, process, and provide services.",
      "MakeMistakes may process assignment data to render the workspace, verify completion workflows, support project building, provide AI-assisted coaching, detect service issues, and deliver support. We do not claim ownership over original student work, and the platform only uses content to operate the service and to provide the features requested by the student."
    ],
  },
  {
    heading: "Technical and Device Information",
    paragraphs: [
      "We may collect device and usage information such as browser information, language preferences, screen resolution, session information, feature usage metrics, logs, crash reports, attempted access patterns, performance diagnostics, and geolocation-derived region information only when necessary for security, compliance, or product reliability. This information helps detect abuse, improve service quality, and maintain secure access controls."
    ],
  },
  {
    heading: "Payment Information",
    paragraphs: [
      "When you buy a plan, we store the order number, plan, amount, date, payment status and the payment reference. Our payment partner handles card numbers and UPI details, and we don't store them."
    ],
  },
  {
    heading: "Cookies and Tracking",
    paragraphs: [
      "The application uses strictly necessary cookies for user session integrity, form validation, access control, and technical stability. Optional functional, analytics, and marketing cookies are only activated when the user has consented to the relevant preference category. We do not enable non-essential tracking before valid consent and we provide a later preference management mechanism to update or withdraw consent.",
      "The current consent categories used by the platform are: strictly necessary, functional, analytics, and marketing. Only categories actually implemented in the product may be used. If a new technology or vendor is introduced, it will be added to the cookie policy and consent notice with a versioned update."
    ],
  },
  {
    heading: "How We Use Personal Information",
    paragraphs: [
      "We use personal information to create and maintain accounts, run authentication and authorization flows, provide learning features, process subscriptions and payments, support bug resolution, provide customer support, comply with legal obligations, and improve the product experience. Assignment content may also be processed to enable AI-powered educational features, project rendering, completion checks, and related learning support."
    ],
  },
  {
    heading: "Third-Party Service Providers",
    paragraphs: [
      "We use other companies for sign-in with Google, email delivery, hosting, the database, payments and the AI mentor. Each one gets only what it needs to do its job. The AI Usage Policy names the AI services."
    ],
  },
  {
    heading: "AI Processing and Data Sharing",
    paragraphs: [
      "When you use the AI mentor, your question and your work in the project are sent to an AI service to produce the answer. The AI Usage Policy names the services and explains what is sent."
    ],
  },
  {
    heading: "Data Storage and Security",
    paragraphs: [
      "We protect personal information with access controls, encrypted connections, hashed passwords and limits on repeated sign-in attempts. No system is completely safe, so we can't promise that a breach will never happen."
    ],
  },
  {
    heading: "Data Retention",
    paragraphs: [
      "Data is retained only for as long as necessary to provide the service, comply with legal obligations, resolve disputes, enforce our policies, and maintain product security. Different categories may have different retention windows depending on subscription status, legal requirements, billing records, support history, and assignment auditing. We maintain deletion and retention controls to align with both operational needs and the law."
    ],
  },
  {
    heading: "Account Deletion",
    paragraphs: [
      "Users may request account deletion through the account settings or support channels. Deletion requests are reviewed and processed in accordance with the Data Retention and Deletion Policy. We do not simply remove the user record while leaving personal information in uploaded files, storage systems, or connected services. Instead, we identify and delete or anonymize account data where appropriate, while preserving legally required records or logs."
    ],
  },
  {
    heading: "User Rights",
    paragraphs: [
      "Users may have rights to access, correct, update, or delete their personal data, to withdraw optional consent where legally available, and to object to certain processing activities when applicable. Requests should be directed to the contact email or grievance channel specified in this policy. Where a request is refused or limited, we will explain the reason and provide the legal basis for the decision where appropriate."
    ],
  },
  {
    heading: "Consent Management",
    paragraphs: [
      "Consent is managed in a versioned and auditable manner. Terms & Conditions acceptance and Privacy Notice acknowledgement are distinct from marketing communication consent; they are not combined into a single mandatory checkbox. Optional analytics and marketing consents are separate choices and can be withdrawn by the user at any time, subject to the platform's product and legal requirements."
    ],
  },
  {
    heading: "Children's Personal Data",
    paragraphs: [
      "MakeMistakes is made for college students and freshers. If you are under 18, a parent or guardian must agree before you create an account. If you believe a child has an account without that agreement, write to us and we will remove it."
    ],
  },
  {
    heading: "Policy Changes",
    paragraphs: [
      "We may update this Privacy Policy from time to time to reflect changes in legal requirements, product features, provider arrangements, or operational practices. Material changes will be highlighted and users will be prompted to review the updated policy where required by consent and version tracking. Previous versions are retained for audit purposes and historical recordkeeping."
    ],
  },
  {
    heading: "Grievance Redressal",
    paragraphs: [
      "If a user has concerns about privacy practices, data handling, or consent, they may submit a complaint through the grievance contact mechanism described in the platform or under the Grievance Redressal Policy. We will acknowledge the complaint, review the concern, and respond with a clear outcome and escalation path if the issue remains unresolved."
    ],
  },
  {
    heading: "Contact Information",
    paragraphs: [
      "For questions about your personal information, use the contact details at the end of this page."
    ],
  },
];

export default function PrivacyPolicyPage() {
  return (
    <LegalPage
      slug="privacy-policy"
      title="Privacy Policy"
      description="This Privacy Policy explains how MakeMistakes handles student and user information in a privacy-conscious and compliance-aware manner."
      sections={sections}
    />
  );
}

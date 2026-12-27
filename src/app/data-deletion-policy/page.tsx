import LegalPage from "@/components/legal/LegalPage";

const sections = [
  {
    heading: "Deleting your account",
    paragraphs: [
      "You can delete your account in Settings. We ask you to type DELETE so it can't happen by accident. It happens at once and can't be undone.",
    ],
  },
  {
    heading: "What is deleted",
    paragraphs: [
      "Your profile, settings, projects, your work in every role, practice interviews, notes, activity, AI conversations, credit records, review results, help messages and sign-in details. Your public portfolio page stops working. If you had agreed to be shown to startups, they can no longer see you.",
    ],
  },
  {
    heading: "What we keep",
    paragraphs: [
      "We keep records of completed payments and refunds: the email address, plan, amount, date and payment reference. Tax and accounting rules require them, and they let us answer questions about a payment.",
    ],
  },
  {
    heading: "What we can't delete for you",
    paragraphs: [
      "Sites that you put online, and anything you gave to an AI building tool, are with those companies, so delete them there. The same goes for code that you pushed to your own GitHub account earlier. Our payment partner keeps its own records under its own policy. AI services may keep requests for a time under their own terms.",
    ],
  },
  {
    heading: "Deleting a part of your information",
    paragraphs: [
      "You can change or clear most of your profile yourself. For anything else, write to us from the email address of your account.",
    ],
  },
];

export default function DataDeletionPolicyPage() {
  return (
    <LegalPage
      slug="data-deletion-policy"
      title="Data Retention and Deletion Policy"
      description="What happens to your information when you delete your account, and what we have to keep."
      sections={sections}
    />
  );
}

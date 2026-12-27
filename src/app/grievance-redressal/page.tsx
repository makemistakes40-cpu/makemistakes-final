import LegalPage from "@/components/legal/LegalPage";

const sections = [
  {
    heading: "What you can write to us about",
    paragraphs: [
      "You can complain about your account, a payment, your personal information, a review of your work, copied content, or how someone behaved on the platform.",
    ],
  },
  {
    heading: "How to complain",
    paragraphs: [
      "Use the Help page in your account, or send an email to the address at the end of this page. Tell us what happened, when it happened and what you want us to do. Add screenshots or an order number if you have them.",
    ],
  },
  {
    heading: "What we do next",
    paragraphs: [
      "A person reads your complaint, checks the records and replies by email. We may ask for more details. We deal first with complaints about safety, privacy and money.",
    ],
  },
  {
    heading: "If you don't agree with the answer",
    paragraphs: [
      "Reply to the same email and say why. Someone will look at it again. You can also go to the consumer helpline or another authority at any time. You don't need our permission.",
    ],
  },
];

export default function GrievanceRedressalPage() {
  return (
    <LegalPage
      slug="grievance-redressal"
      title="Grievance Redressal Policy"
      description="How to make a complaint and what happens after you do."
      sections={sections}
    />
  );
}

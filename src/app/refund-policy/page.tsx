import LegalPage from "@/components/legal/LegalPage";

const sections = [
  {
    heading: "How payment works",
    paragraphs: [
      "A paid plan is one payment for a set time: 30 days for Builder and four months for Pro. The price is shown before you pay.",
      "Plans don't renew by themselves. There is nothing to cancel, and we never charge you again without a new order from you.",
    ],
  },
  {
    heading: "If a payment fails",
    paragraphs: [
      "If money left your account but the plan didn't start, open Billing and check your payment history. If it still isn't there after an hour, write to us with the order number or payment reference. We will either start the plan or return the money.",
    ],
  },
  {
    heading: "Asking for a refund",
    paragraphs: [
      "Write to us from the email address of your account. Include the order number from your receipt and the reason. We look at each request and reply by email with a decision.",
      "This doesn't limit the rights you have under Indian consumer protection law, for example if you were charged twice or the service didn't work as described.",
    ],
  },
  {
    heading: "What happens after a refund",
    paragraphs: [
      "The refunded time is removed from your plan. If you have no other paid time left, your account returns to the free plan. Your projects and portfolio stay.",
      "The money goes back to the payment method you used. How long it takes depends on your bank.",
    ],
  },
  {
    heading: "Deleting your account",
    paragraphs: [
      "Deleting your account doesn't create a refund. If you want one, ask before you delete, because we need the account to confirm that the order is yours.",
    ],
  },
];

export default function RefundPolicyPage() {
  return (
    <LegalPage
      slug="refund-policy"
      title="Refund & Cancellation Policy"
      description="How plans, failed payments and refunds work on MakeMistakes."
      sections={sections}
    />
  );
}

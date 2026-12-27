import LegalPage from "@/components/legal/LegalPage";

const sections = [
  {
    heading: "What AI Features Are Available",
    paragraphs: [
      "MakeMistakes may offer AI-powered learning support, feedback on your work, and project guidance. These features are intended to assist learning and improve productivity, but they are not equivalent to a teacher, legal adviser, or final authority. Users should interpret AI outputs as support rather than definitive truth."
    ],
  },
  {
    heading: "What Information May Be Processed",
    paragraphs: [
      "When you use the AI mentor, we send it your question, recent messages, the problem you are working on, and your work in the project so far. When you ask for a review, we send your answers for that role, earlier answers it builds on, and what you wrote in the steps before it, such as Discover and Research. In a practice interview, we send your finished work and your interview answers. Only you see the practice and its feedback. Don't put passwords, keys or other people's personal details in your answers or messages."
    ],
  },
  {
    heading: "Third-Party Providers",
    paragraphs: [
      "The AI mentor runs on services from other companies. Depending on your plan and which service is available, a request may go to Google (Gemini), Groq, OpenRouter or OpenAI. OpenRouter may pass it on to the company that runs the chosen model."
    ],
  },
  {
    heading: "Uploaded Assignments and Data Sharing",
    paragraphs: [
      "Your work is sent only when you use a feature that needs the AI, such as asking the mentor a question or requesting a review. If you copy your instructions into an AI building tool, you share them with that company under its own terms."
    ],
  },
  {
    heading: "Data Usage for Training",
    paragraphs: [
      "MakeMistakes doesn't train AI models on your work. The companies listed above handle requests under their own terms, which can differ, so check their terms if this matters to you."
    ],
  },
  {
    heading: "AI Limitations",
    paragraphs: [
      "AI-generated outputs may contain inaccuracies, omissions, or context-specific mistakes. They are not a substitute for direct instruction, independent validation, or professional judgment. Students remain responsible for verifying the quality and suitability of AI outputs before using them in academic or professional work."
    ],
  },
  {
    heading: "Academic Responsibility",
    paragraphs: [
      "Students are expected to use AI support responsibly and in line with academic integrity requirements. AI should be used to learn and build understanding, not to misrepresent original work or bypass legitimate assessment standards."
    ],
  },
];

export default function AIUsagePolicyPage() {
  return (
    <LegalPage
      slug="ai-usage-policy"
      title="AI Usage Policy"
      description="This AI Usage Policy explains the nature of AI features on MakeMistakes, what data may be processed, the limits of automated assistance, and the student's responsibility to validate outputs."
      sections={sections}
    />
  );
}

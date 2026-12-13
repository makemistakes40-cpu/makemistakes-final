import type {
  NovaImplementationStep,
  NovaMissionTaskGuide,
} from "@/lib/nova/implementationPlan";

export interface BeginnerConceptGuide {
  title: string;
  plainMeaning: string;
  templateTitle: string;
  templateLines: string[];
}

interface ConceptRule {
  pattern: RegExp;
  guide: (productName: string, step: NovaImplementationStep) => BeginnerConceptGuide;
}

const CONCEPT_RULES: ConceptRule[] = [
  {
    pattern: /\b(prd|product requirements?|requirement alignment|scope)\b/i,
    guide: (productName, step) => ({
      title: "Product Requirements Document (PRD)",
      plainMeaning: `A PRD is just a short 1-page note written in plain English BEFORE you code. It answers: who will use ${productName}, what problem it solves, and the exact features you are building first.`,
      templateTitle: `Starter PRD outline for ${productName}`,
      templateLines: [
        `1. Problem: What problem does ${productName} solve in 1-2 sentences?`,
        "2. Users: Who are the main users (e.g., Buyer, Seller, Admin) and what does each want?",
        `3. Must-Have Features (V1): List the 3-5 core screens/actions needed for "${step.title}".`,
        "4. Out of Scope: Note 1-2 things you are skipping for now so you finish faster.",
      ],
    }),
  },
  {
    pattern: /\b(journey|user flow|workflow|persona|stories)\b/i,
    guide: (productName) => ({
      title: "User Journey & Workflow Map",
      plainMeaning: `A step-by-step path showing what a person clicks and sees from opening ${productName} to completing their goal (like a storyboard of screens).`,
      templateTitle: `Starter User Flow for ${productName}`,
      templateLines: [
        "1. Entry: User opens the landing/login page.",
        "2. Action: Describe the main form, search, or button they use.",
        "3. Result: What confirmation or updated screen they see when it succeeds.",
        "4. Mistake handling: What helpful message appears if an input is empty or fails.",
      ],
    }),
  },
  {
    pattern: /\b(wireframe|prototype|ui|ux|screen|design|layout)\b/i,
    guide: (productName) => ({
      title: "Wireframes & UI Screen Design",
      plainMeaning: `Simple sketches or rough screen layouts for ${productName} showing where buttons, menus, and text go—focus on clarity for the user before worrying about colors.`,
      templateTitle: `Quick Screen Checklist for ${productName}`,
      templateLines: [
        "1. Screen name & purpose (e.g., Home Dashboard — shows active orders).",
        "2. Key buttons/inputs needed on that screen.",
        "3. Navigation link: Where clicking each button takes the user next.",
      ],
    }),
  },
  {
    pattern: /\b(database|schema|data model|entities|collection|table|sql|mongo)\b/i,
    guide: (productName) => ({
      title: "Database Schema / Data Model",
      plainMeaning: `A simple list of what information ${productName} saves permanently (like Users, Items, Bookings) and what fields each record needs (like name, email, price, createdAt).`,
      templateTitle: `Starter Data Model for ${productName}`,
      templateLines: [
        "1. Users: id, name, email, role, createdAt",
        "2. Main item (e.g. Listing / Order): id, ownerId, title, status, createdAt",
        "3. Relationship: Note how records connect (e.g., one User owns many Listings).",
      ],
    }),
  },
  {
    pattern: /\b(api|contract|endpoint|route|architecture|spec)\b/i,
    guide: (productName) => ({
      title: "Architecture & API Contracts",
      plainMeaning: `A clear list of the backend URLs your ${productName} frontend calls, what data each call sends, and what JSON response it gets back.`,
      templateTitle: `Mini API Spec for ${productName}`,
      templateLines: [
        "1. Route & Method: e.g. POST /api/items (what creates or fetches data)",
        "2. Input Body: e.g. { title, price } (required fields)",
        "3. Success Response: e.g. 200 OK { id, title } or 400 error if invalid",
      ],
    }),
  },
  {
    pattern: /\b(qa|test|bug|security|access control|auth|review)\b/i,
    guide: (productName) => ({
      title: "Testing & Security Verification",
      plainMeaning: `Checking that ${productName} works end-to-end without crashes, protects private user actions, and handles bad inputs cleanly.`,
      templateTitle: `Quick Test Checklist for ${productName}`,
      templateLines: [
        "1. Happy path: Test the normal flow from start to finish and confirm it saves.",
        "2. Invalid input: Submit an empty/wrong value and confirm a helpful error appears.",
        "3. Permission check: Confirm logged-out or unauthorized users cannot edit someone else's data.",
      ],
    }),
  },
  {
    pattern: /\b(deploy|live|production|ci|cd|environment|env)\b/i,
    guide: (productName) => ({
      title: "Deployment & Production Setup",
      plainMeaning: `Putting ${productName} on a live public URL with your secret keys stored safely in hosting Environment Variables so anyone can open and use it.`,
      templateTitle: `Launch Checklist for ${productName}`,
      templateLines: [
        "1. Verify production build succeeds locally with zero errors.",
        "2. Add required env variables (DATABASE_URL, secrets) in hosting settings.",
        "3. Open the deployed live URL and test sign-in + main feature once.",
      ],
    }),
  },
  {
    pattern: /\b(backlog|launch|iteration|improvement|metrics|kpi|margin)\b/i,
    guide: (productName) => ({
      title: "Launch Readiness & Metrics",
      plainMeaning: `Deciding how you will measure whether ${productName} is actually helping users after launch, and listing the next small improvements for Version 2.`,
      templateTitle: `Post-Launch Notes for ${productName}`,
      templateLines: [
        "1. Main success number: e.g. Sign-ups completed or orders finished per week.",
        "2. Known rough edges: Note 1-2 minor fixes queued for next release.",
        "3. Next version idea: One high-value feature users would want after V1.",
      ],
    }),
  },
];

/** Return a beginner-friendly plain-English explanation and starter outline for a deliverable. */
export function explainDeliverableForBeginner(
  deliverable: string,
  step: NovaImplementationStep,
  productName = "your product"
): BeginnerConceptGuide {
  for (const rule of CONCEPT_RULES) {
    if (rule.pattern.test(deliverable) || rule.pattern.test(step.title)) {
      return rule.guide(productName, step);
    }
  }

  return {
    title: deliverable,
    plainMeaning: `This deliverable proves you completed "${step.title}" for ${productName}: ${step.technicalObjective || step.explanation}`,
    templateTitle: `How to complete "${deliverable}"`,
    templateLines: [
      `1. Write a brief summary for ${productName} covering: ${step.technicalObjective || step.title}.`,
      step.relevantFiles.length
        ? `2. Save or update your notes/code in: ${step.relevantFiles.join(", ")}.`
        : "2. Record clear notes describing what you built and verified.",
      "3. Check off the mission acceptance criteria and click Submit & Review.",
    ],
  };
}

/** Return plain-English instructions and an example for an individual task inside a mission. */
export function resolveTaskGuide(
  step: NovaImplementationStep,
  taskText: string,
  taskIndex: number,
  productName = "your product"
): NovaMissionTaskGuide {
  const aiGuide = step.taskGuides?.[taskIndex];
  if (aiGuide && aiGuide.beginnerExplanation) {
    return aiGuide;
  }

  const matchedRule = CONCEPT_RULES.find(
    (rule) =>
      rule.pattern.test(taskText) ||
      rule.pattern.test(step.title) ||
      (step.deliverables || []).some((d) => rule.pattern.test(d))
  );

  const fileHint = step.relevantFiles[taskIndex] || step.relevantFiles[0] || "";
  const matchedGuide = matchedRule ? matchedRule.guide(productName, step) : null;

  return {
    title: taskText,
    beginnerExplanation: matchedGuide
      ? `${matchedGuide.plainMeaning} For this task specifically: break "${taskText}" down into clear, plain notes or working code for ${productName}.`
      : `In plain words, this step asks you to work on "${taskText}" for ${productName}${step.role ? ` (wearing the ${step.role} hat)` : ""}.`,
    howToSteps: [
      fileHint
        ? `Open or create \`${fileHint}\` in your project workspace (or draft notes in the Submission box below).`
        : "Draft clear notes or code in your workspace covering this task.",
      `Focus specifically on: ${taskText}`,
      matchedGuide?.templateLines[taskIndex % matchedGuide.templateLines.length] ||
        `Verify your work against the mission outcome: ${step.technicalObjective || step.title}.`,
    ],
    example: matchedGuide
      ? matchedGuide.templateLines.join(" | ")
      : `Example for ${productName}: Explain in 2-3 sentences what you implemented for "${taskText}" and how you tested it.`,
  };
}

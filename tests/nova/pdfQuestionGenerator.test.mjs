import assert from "node:assert/strict";
import test from "node:test";

process.env.JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "pdf-question-test-secret-0123456789abcdef";
process.env.DATABASE_URL = "mongodb://pdf-question-test.invalid/test";

const [
  { POST: postPdfQuestions },
  { POST: postValidatePdfAnswer },
  {
    analyzePdfAndGenerateQuestions,
    buildFallbackPdfAnalysis,
    evaluatePdfAnswerFallback,
    extractPdfTextFromBuffer,
    parseGeneratedPdfAnalysis,
    validatePdfQuestionAnswer,
  },
  { signSessionToken },
  { reviewNovaStepEvidence },
] = await Promise.all([
  import("../../src/app/api/nova/pdf-questions/route.ts"),
  import("../../src/app/api/nova/pdf-questions/validate/route.ts"),
  import("../../src/lib/nova/pdfQuestionGenerator.ts"),
  import("../../src/lib/authSession.ts"),
  import("../../src/lib/nova/review.ts"),
]);

function buildMinimalPdfBuffer(lines) {
  const escaped = lines.map((line) => line.replace(/[()\\]/g, "\\$&"));
  const streamLines = ["BT", "/F1 12 Tf", "50 740 Td"];
  escaped.forEach((line, idx) => {
    if (idx > 0) streamLines.push("0 -18 Td");
    streamLines.push(`(${line}) Tj`);
  });
  streamLines.push("ET");
  const streamContent = streamLines.join("\n");

  const obj1 = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
  const obj2 = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
  const obj3 =
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n";
  const obj4 = `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, "latin1")} >>\nstream\n${streamContent}\nendstream\nendobj\n`;
  const obj5 =
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n";

  const header = "%PDF-1.4\n";
  const bodyObjects = [obj1, obj2, obj3, obj4, obj5];
  const offsets = [];
  let cursor = Buffer.byteLength(header, "latin1");
  for (const obj of bodyObjects) {
    offsets.push(cursor);
    cursor += Buffer.byteLength(obj, "latin1");
  }
  const xrefStart = cursor;
  const xrefEntries = offsets
    .map((off) => `${String(off).padStart(10, "0")} 00000 n \n`)
    .join("");
  const trailer = `xref\n0 6\n0000000000 65535 f \n${xrefEntries}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`;

  return Buffer.from(header + bodyObjects.join("") + trailer, "latin1");
}

function makeFakeDb() {
  const workspaces = [
    {
      workspaceId: "ws-1",
      problemId: "P000002",
      userId: "student@example.com",
    },
  ];
  return {
    collection(name) {
      return {
        async findOne(query) {
          if (name === "build_workspaces" || name === "workspaces" || name === "user_journeys") {
            return (
              workspaces.find(
                (w) => w.problemId === query.problemId && w.userId === query.userId
              ) || null
            );
          }
          return null;
        },
        find() {
          return {
            sort() {
              return this;
            },
            limit() {
              return this;
            },
            async toArray() {
              return [];
            },
          };
        },
      };
    },
  };
}

test("POST /api/nova/pdf-questions rejects unauthenticated callers", async () => {
  const form = new FormData();
  form.set("file", new File([buildMinimalPdfBuffer(["RetailLink PRD Overview"])], "prd.pdf", { type: "application/pdf" }));

  const res = await postPdfQuestions(
    new Request("http://localhost/api/nova/pdf-questions", {
      method: "POST",
      body: form,
    })
  );
  assert.equal(res.status, 401);
});

test("POST /api/nova/pdf-questions rejects non-PDF or spoofed magic header uploads", async () => {
  const token = signSessionToken({ userId: "student@example.com", email: "student@example.com", role: "student" });
  const form = new FormData();
  form.set(
    "file",
    new File([Buffer.from("<html><body>Not a real PDF</body></html>")], "fake.pdf", {
      type: "application/pdf",
    })
  );

  const res = await postPdfQuestions(
    new Request("http://localhost/api/nova/pdf-questions", {
      method: "POST",
      headers: { cookie: `makemistakes_session=${token}` },
      body: form,
    })
  );
  const data = await res.json();
  assert.equal(res.status, 400);
  assert.equal(data.ok, false);
});

test("extractPdfTextFromBuffer rejects image-only or empty-text PDFs cleanly", async () => {
  const emptyTextPdf = buildMinimalPdfBuffer(["Hi"]);
  await assert.rejects(
    () => extractPdfTextFromBuffer(emptyTextPdf),
    (err) => err?.status === 422 && /No readable text/i.test(err.message)
  );
});

test("analyzePdfAndGenerateQuestions extracts PRD text and generates grounded Nova questions", async () => {
  const prdPdf = buildMinimalPdfBuffer([
    "RetailLink PRD v1.2 - Direct Store Inventory Sync",
    "Objective: Eliminate distributor middleman markups for neighborhood kirana stores.",
    "Primary API: POST /api/orders reserves warehouse stock with 15-minute payment hold.",
    "Acceptance Target: P95 checkout latency below 450ms and zero oversold inventory.",
  ]);

  let capturedPrompt = "";
  const mockFetch = async (_url, init) => {
    const parsedBody = JSON.parse(init.body);
    capturedPrompt = parsedBody.messages[1].content;
    return new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                documentSummary:
                  "This PRD defines RetailLink v1.2 for direct store inventory sync via POST /api/orders with a 15-minute reservation hold.",
                questions: [
                  {
                    id: "q1",
                    focusArea: "Stock Reservation Hold",
                    question:
                      "Your PRD specifies a 15-minute payment hold on POST /api/orders. How does your system release stock cleanly if payment expires?",
                    whyItMatters: "Prevents permanent inventory lockups when checkouts are abandoned.",
                    expectedSignal:
                      "Describes an expiration check or atomic status release so inventory is never oversold.",
                  },
                  {
                    id: "q2",
                    focusArea: "Latency & Scale",
                    question:
                      "The document sets a P95 checkout latency target below 450ms. Which database operations sit on the critical path of POST /api/orders?",
                    whyItMatters: "Confirms awareness of query latency bottlenecks against the stated SLA.",
                    expectedSignal: "Identifies stock check, order write, and indexed lookup steps.",
                  },
                  {
                    id: "q3",
                    focusArea: "Business Scope",
                    question:
                      "How does RetailLink eliminate distributor markups for kirana stores in your architecture?",
                    whyItMatters: "Checks core domain alignment between the PRD goal and implementation.",
                    expectedSignal: "Links direct brand catalog pricing and warehouse dispatch directly to stores.",
                  },
                ],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { "Content-Type": "application/json" } }
    );
  };

  const analysis = await analyzePdfAndGenerateQuestions({
    fileName: "RetailLink_PRD.pdf",
    buffer: prdPdf,
    productName: "RetailLink",
    stepTitle: "Architecture & Stock Reservation",
    providerConfigs: [
      {
        provider: "openai",
        apiKey: "test-key",
        baseUrl: "https://mock-llm.invalid/v1",
        model: "test-model",
      },
    ],
    fetchImpl: mockFetch,
  });

  assert.match(capturedPrompt, /RetailLink PRD v1\.2/i);
  assert.match(capturedPrompt, /POST \/api\/orders/i);
  assert.equal(analysis.source, "nova");
  assert.equal(analysis.fileName, "RetailLink_PRD.pdf");
  assert.equal(analysis.pageCount, 1);
  assert.equal(analysis.questions.length, 4);
  assert.match(analysis.documentExcerpt, /RetailLink PRD v1\.2/i);
  assert.match(analysis.questions[0].question, /15-minute payment hold/i);
});

test("analyzePdfAndGenerateQuestions falls back to exactly 4 extracted PDF questions if LLM providers fail", async () => {
  const specPdf = buildMinimalPdfBuffer([
    "Notification Engine Specification v2",
    "Retry policy uses exponential backoff up to 5 delivery attempts.",
    "Dead-letter alerts route failed webhook payloads to ops monitoring.",
  ]);

  const analysis = await analyzePdfAndGenerateQuestions({
    fileName: "NotificationSpec.pdf",
    buffer: specPdf,
    providerConfigs: [
      {
        provider: "groq",
        apiKey: "bad-key",
        baseUrl: "https://mock-llm.invalid/v1",
        model: "mock",
      },
    ],
    fetchImpl: async () => new Response("Provider down", { status: 503 }),
  });

  assert.equal(analysis.source, "extracted");
  assert.equal(analysis.questions.length, 4);
  assert.match(analysis.questions[0].question, /Notification Engine Specification v2/i);
  assert.match(buildFallbackPdfAnalysis("Line A with enough characters\nLine B with enough details", "a.pdf").documentSummary, /a\.pdf/);
  assert.equal(parseGeneratedPdfAnalysis("not json"), null);
});

test("POST /api/nova/pdf-questions analyzes valid PDF end-to-end when authenticated", async () => {
  globalThis.__novaChatRouteTestDb = makeFakeDb();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("chat/completions")) {
      return new Response("offline", { status: 503 });
    }
    return originalFetch(url);
  };

  try {
    const token = signSessionToken({ userId: "student@example.com", email: "student@example.com", role: "student" });
    const form = new FormData();
    form.set(
      "file",
      new File(
        [
          buildMinimalPdfBuffer([
            "RetailLink PRD Goal Direct Store Access and Invoice Reconciliation",
            "Milestone One requires order creation API and stock audit ledger.",
            "Security rule requires strict userId tenant scoping on every API call.",
          ]),
        ],
        "RetailLink_PRD.pdf",
        { type: "application/pdf" }
      )
    );
    form.set("problemId", "P000002");
    form.set("stepTitle", "Order Creation API");
    form.set("productName", "RetailLink");

    const res = await postPdfQuestions(
      new Request("http://localhost/api/nova/pdf-questions", {
        method: "POST",
        headers: { cookie: `makemistakes_session=${token}` },
        body: form,
      })
    );
    const data = await res.json();
    assert.equal(res.status, 200);
    assert.equal(data.ok, true);
    assert.equal(data.fileName, "RetailLink_PRD.pdf");
    assert.equal(data.pageCount, 1);
    assert.equal(data.questions.length, 4);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.__novaChatRouteTestDb = undefined;
  }
});

test("POST /api/nova/pdf-questions/validate enforces auth, checks empty answers, and validates student response", async () => {
  const unauthRes = await postValidatePdfAnswer(
    new Request("http://localhost/api/nova/pdf-questions/validate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Q1?", userAnswer: "My answer" }),
    })
  );
  assert.equal(unauthRes.status, 401);

  globalThis.__novaChatRouteTestDb = makeFakeDb();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("chat/completions")) {
      return new Response("offline", { status: 503 });
    }
    return originalFetch(url);
  };

  try {
    const token = signSessionToken({ userId: "student@example.com", email: "student@example.com", role: "student" });
    const emptyRes = await postValidatePdfAnswer(
      new Request("http://localhost/api/nova/pdf-questions/validate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `makemistakes_session=${token}`,
        },
        body: JSON.stringify({ problemId: "P000002", question: "Q1?", userAnswer: "   " }),
      })
    );
    assert.equal(emptyRes.status, 400);

    const okRes = await postValidatePdfAnswer(
      new Request("http://localhost/api/nova/pdf-questions/validate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          cookie: `makemistakes_session=${token}`,
        },
        body: JSON.stringify({
          problemId: "P000002",
          fileName: "RetailLink_PRD.pdf",
          question: "How does POST /api/orders prevent overselling?",
          expectedSignal: "Uses a 15-minute stock reservation hold and atomic inventory decrement.",
          documentExcerpt: "POST /api/orders reserves warehouse stock with 15-minute payment hold.",
          userAnswer: "POST /api/orders places a 15-minute reservation hold on warehouse stock and performs an atomic inventory check so no overselling happens.",
        }),
      })
    );
    const evaluated = await okRes.json();
    assert.equal(okRes.status, 200);
    assert.equal(evaluated.ok, true);
    assert.equal(evaluated.verdict, "accurate");
    assert.ok(evaluated.feedback.length > 10);
    assert.match(evaluated.suggestedAnswer, /15-minute/i);

    const poor = evaluatePdfAnswerFallback({
      question: "How does POST /api/orders prevent overselling?",
      expectedSignal: "Uses a 15-minute stock reservation hold.",
      userAnswer: "ok",
    });
    assert.equal(poor.verdict, "needs_improvement");

    const llmEval = await validatePdfQuestionAnswer({
      fileName: "prd.pdf",
      question: "What is the P95 checkout latency SLA?",
      userAnswer: "Below 450ms",
      providerConfigs: [
        {
          provider: "openai",
          apiKey: "test-key",
          baseUrl: "https://mock-llm.invalid/v1",
          model: "test-model",
        },
      ],
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    verdict: "accurate",
                    feedback: "Correct — the PRD specifies P95 checkout latency below 450ms.",
                    suggestedAnswer: "The PRD requires P95 checkout latency below 450ms on POST /api/orders.",
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        ),
    });
    assert.equal(llmEval.source, "nova");
    assert.equal(llmEval.verdict, "accurate");
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.__novaChatRouteTestDb = undefined;
  }
});

test("POST /api/nova/pdf-questions blocks access to another user's problemId", async () => {
  globalThis.__novaChatRouteTestDb = makeFakeDb();
  try {
    const token = signSessionToken({ userId: "other@example.com", email: "other@example.com", role: "student" });
    const form = new FormData();
    form.set(
      "file",
      new File([buildMinimalPdfBuffer(["RetailLink PRD Overview Scope Goals"])], "prd.pdf", {
        type: "application/pdf",
      })
    );
    form.set("problemId", "P000002");

    const res = await postPdfQuestions(
      new Request("http://localhost/api/nova/pdf-questions", {
        method: "POST",
        headers: { cookie: `makemistakes_session=${token}` },
        body: form,
      })
    );
    assert.ok(res.status === 403 || res.status === 404);
  } finally {
    globalThis.__novaChatRouteTestDb = undefined;
  }
});

test("reviewNovaStepEvidence connects uploaded PDFs and validated Q&As to approve matching missions", () => {
  const step = {
    id: "step-1",
    title: "Product Strategy & Requirement Alignment",
    explanation: "",
    technicalObjective: "",
    relevantFiles: [],
    proposedChanges: [],
    dependsOn: [],
    acceptanceCriteria: [
      "All five user personas have documented end-to-end journey maps.",
      "Core features mapped to technical requirements.",
    ],
    validationMethod: "review",
    status: "executing",
  };

  // Unanswered Q&As with short notes are still rejected cleanly instead of passing blindly
  const unansweredVerdict = reviewNovaStepEvidence(step, {
    type: "notes",
    value: "i uploaded PRD of RetailLink Project.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
    attachedPdfs: [
      {
        slotIndex: 0,
        deliverableLabel: "Product Requirements Document (PRD)",
        fileName: "RetailLink_PRD.pdf",
        documentSummary: "Core features and technical requirements for RetailLink.",
        documentExcerpt:
          "5 user personas with documented end-to-end journey maps and core features mapped to technical requirements.",
        qaChecks: [
          { question: "What transitions happen in Workflow 1?", userAnswer: "" },
        ],
      },
    ],
  });
  assert.equal(unansweredVerdict.reviewStatus, "changes_required");
  assert.match(unansweredVerdict.feedback, /Confidence Check/i);

  // Needs-revision Q&As also block final approval
  const revisionVerdict = reviewNovaStepEvidence(step, {
    type: "notes",
    value: "i uploaded PRD of RetailLink Project.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
    attachedPdfs: [
      {
        slotIndex: 0,
        deliverableLabel: "Product Requirements Document (PRD)",
        fileName: "RetailLink_PRD.pdf",
        documentSummary: "RetailLink PRD.",
        documentExcerpt:
          "All five user personas documented end-to-end journey maps. Core features mapped to technical requirements.",
        qaChecks: [
          {
            question: "What transitions happen in Workflow 1?",
            userAnswer: "Not sure",
            verdict: "needs_improvement",
          },
        ],
      },
    ],
  });
  assert.equal(revisionVerdict.reviewStatus, "changes_required");
  assert.match(revisionVerdict.feedback, /Needs Revision/i);

  // Unrelated PDFs still fail honest criteria check even if deliverableLabel sounds relevant and Q&As are answered
  const unrelatedVerdict = reviewNovaStepEvidence(step, {
    type: "notes",
    value: "i uploaded PRD of RetailLink Project.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
    attachedPdfs: [
      {
        slotIndex: 1,
        deliverableLabel: "User Journey Mapping Document",
        fileName: "Pastry_Recipe.pdf",
        documentSummary: "Chocolate croissant baking instructions.",
        documentExcerpt: "Preheat oven to 200C and bake butter dough for 22 minutes.",
        qaChecks: [
          {
            question: "What temperature is used?",
            userAnswer: "200C oven bake for 22 minutes.",
            verdict: "accurate",
          },
        ],
      },
    ],
  });
  assert.equal(unrelatedVerdict.reviewStatus, "more_evidence");

  // Real matching PRD + User Journey Mapping PDFs + verified answers approve even with brief notes
  const approvedVerdict = reviewNovaStepEvidence(step, {
    type: "notes",
    value: "i uploaded PRD of RetailLink Project.",
    submittedAt: new Date().toISOString(),
    reviewStatus: "submitted",
    attachedPdfs: [
      {
        slotIndex: 0,
        deliverableLabel: "Product Requirements Document (PRD)",
        fileName: "RetailLink_PRD.pdf",
        documentSummary: "Defines core RetailLink platform features and technical requirements.",
        documentExcerpt:
          "Section 2: Core features mapped to technical requirements including catalog APIs, order ledger, and RBAC.",
        qaChecks: [
          {
            question: "How does Workflow 1 route product submissions?",
            userAnswer: "Business Owner submits product item into Pending Operations Review queue.",
            verdict: "accurate",
          },
        ],
      },
      {
        slotIndex: 1,
        deliverableLabel: "User Journey Mapping Document",
        fileName: "RetailLink_User_Journeys.pdf",
        documentSummary: "End-to-end journey maps across all 5 RetailLink user personas.",
        documentExcerpt:
          "Documented end-to-end journey maps for all five user personas: Retailer, Brand, Ops, Logistics, Admin.",
        qaChecks: [
          {
            question: "Which personas have end-to-end flows?",
            userAnswer: "All five user personas including Retailer, Brand, Ops, Logistics, and Admin.",
            verdict: "accurate",
          },
        ],
      },
    ],
  });
  assert.equal(approvedVerdict.reviewStatus, "approved");
  assert.deepEqual(approvedVerdict.missingCriteria, []);
});

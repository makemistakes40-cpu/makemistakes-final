"use client";

import React, { useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowUpRight,
  BookOpen,
  Briefcase,
  Check,
  CheckCircle2,
  ChevronDown,
  Circle,
  ClipboardCheck,
  FileText,
  HelpCircle,
  Lightbulb,
  ListChecks,
  ListOrdered,
  Loader2,
  Package,
  Sparkles,
  Target,
  Upload,
  Wrench,
  X,
} from "lucide-react";
import type {
  PdfAnswerValidationResult,
  PdfAnswerVerdict,
  PdfConfidenceAnalysis,
} from "@/lib/nova/pdfQuestionGenerator";
import type {
  NovaAttachedPdfDocumentEvidence,
  NovaImplementationPlan,
  NovaImplementationStep,
  NovaStepEvidence,
  NovaStepEvidenceType,
  NovaStepReviewStatus,
} from "@/lib/nova/implementationPlan";
import { getMissionStatus, getProductPhase, PRODUCT_PHASES } from "@/components/journey/buildos/roadmap";
import { explainDeliverableForBeginner, resolveTaskGuide } from "@/lib/nova/beginnerGuides";

export interface NovaMissionWorkspaceProps {
  plan: NovaImplementationPlan;
  step: NovaImplementationStep;
  stepIndex: number;
  progressLabel: string;
  problemId?: string;
  productName?: string;
  evidence?: NovaStepEvidence;
  focusedTaskIndex?: number | null;
  completedTasks?: number[];
  onToggleTaskComplete?: (stepId: string, taskIndex: number) => void;
  onAskNovaExplain?: (promptText: string, step: NovaImplementationStep) => void;
  onSubmit: (
    stepId: string,
    evidence: {
      type: NovaStepEvidenceType;
      value: string;
      attachedPdfs?: NovaAttachedPdfDocumentEvidence[];
    }
  ) => void;
  onReview: (stepId: string) => void;
  reviewBusy?: boolean;
  busy: boolean;
  submissionError?: string | null;
  reviewStatus?: NovaStepReviewStatus | "not_submitted";
}

const EVIDENCE_TYPES: Array<{ id: NovaStepEvidenceType; label: string; placeholder: string }> = [
  { id: "notes", label: "Evidence notes", placeholder: "Describe what you built and how it meets the checklist above" },
  { id: "github", label: "GitHub commit", placeholder: "Commit SHA (7–40 hexadecimal characters)" },
  { id: "url", label: "Deployment URL", placeholder: "https://your-project.example" },
];

function ReviewBadge({ status }: { status: NovaStepReviewStatus | "not_submitted" }) {
  const config: Record<
    NovaStepReviewStatus | "not_submitted",
    { label: string; className: string; Icon: typeof Circle }
  > = {
    not_submitted: { label: "Not submitted", className: "border-zinc-300 text-zinc-600", Icon: Circle },
    submitted: { label: "Submitted · awaiting verification", className: "border-sky-200 text-sky-800", Icon: Circle },
    under_review: { label: "Under review", className: "border-amber-200 text-amber-800", Icon: Loader2 },
    approved: { label: "Approved", className: "border-emerald-200 text-emerald-800", Icon: CheckCircle2 },
    changes_required: { label: "Changes required", className: "border-rose-200 text-rose-800", Icon: AlertTriangle },
    more_evidence: { label: "More evidence needed", className: "border-amber-200 text-amber-800", Icon: AlertTriangle },
    unable_to_verify: { label: "Unable to verify", className: "border-rose-200 text-rose-800", Icon: AlertTriangle },
  };
  const { label, className, Icon } = config[status];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-medium ${className}`}>
      <Icon className={`h-3 w-3 ${status === "under_review" ? "animate-spin" : ""}`} />
      {label}
    </span>
  );
}

function MissionSection({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Target;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="border-b border-zinc-200 py-5 last:border-b-0">
      <h3 className="mb-2 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">
        <Icon className="h-3.5 w-3.5 text-emerald-600" />
        {title}
      </h3>
      <div className="text-[13px] leading-6 text-zinc-700">{children}</div>
    </section>
  );
}

function missionStatusLabel(plan: NovaImplementationPlan, step: NovaImplementationStep): string {
  const status = getMissionStatus(plan, step);
  return status.charAt(0).toUpperCase() + status.slice(1);
}

export default function NovaMissionWorkspace({
  plan,
  step,
  stepIndex,
  progressLabel,
  problemId,
  productName = "your product",
  evidence,
  focusedTaskIndex = null,
  completedTasks,
  onToggleTaskComplete,
  onAskNovaExplain,
  onSubmit,
  onReview,
  reviewBusy,
  busy,
  submissionError,
}: NovaMissionWorkspaceProps) {
  const [evidenceTypesByStep, setEvidenceTypesByStep] = useState<Record<string, NovaStepEvidenceType>>({});
  const [draftsByStep, setDraftsByStep] = useState<
    Record<string, Partial<Record<NovaStepEvidenceType, string>>>
  >({});
  const [summaryDraftsByStep, setSummaryDraftsByStep] = useState<Record<string, string>>({});
  const [expandedTasksByStep, setExpandedTasksByStep] = useState<Record<string, Record<number, boolean>>>({});
  const [localCompletedTasksByStep, setLocalCompletedTasksByStep] = useState<Record<string, number[]>>({});
  const [expandedDeliverablesByStep, setExpandedDeliverablesByStep] = useState<Record<string, Record<number, boolean>>>({});
  const [pdfDocsByStep, setPdfDocsByStep] = useState<
    Record<string, [PdfConfidenceAnalysis | null, PdfConfidenceAnalysis | null]>
  >({});
  const [pdfSlotBusyByStep, setPdfSlotBusyByStep] = useState<Record<string, [boolean, boolean]>>({});
  const [pdfErrorByStep, setPdfErrorByStep] = useState<Record<string, string | null>>({});
  const [pdfAnswersByStep, setPdfAnswersByStep] = useState<Record<string, Record<string, string>>>({});
  const [pdfValidationsByStep, setPdfValidationsByStep] = useState<
    Record<string, Record<string, PdfAnswerValidationResult>>
  >({});
  const [pdfValidatingByStep, setPdfValidatingByStep] = useState<
    Record<string, Record<string, boolean>>
  >({});
  const [pdfValidateErrorsByStep, setPdfValidateErrorsByStep] = useState<
    Record<string, Record<string, string>>
  >({});
  const pdfSlot0InputRef = useRef<HTMLInputElement | null>(null);
  const pdfSlot1InputRef = useRef<HTMLInputElement | null>(null);
  const resolvedCompletedTasks = completedTasks ?? localCompletedTasksByStep[step.id] ?? [];
  const completedTaskSet = new Set(resolvedCompletedTasks);

  const toggleTaskDone = (taskIndex: number) => {
    if (onToggleTaskComplete) {
      onToggleTaskComplete(step.id, taskIndex);
      return;
    }
    setLocalCompletedTasksByStep((previous) => {
      const current = previous[step.id] || [];
      const next = current.includes(taskIndex)
        ? current.filter((idx) => idx !== taskIndex)
        : [...current, taskIndex];
      return { ...previous, [step.id]: next };
    });
  };
  const evidenceType = evidenceTypesByStep[step.id] || evidence?.type || "notes";
  const stepDrafts = draftsByStep[step.id] || {};
  const values: Record<NovaStepEvidenceType, string> = {
    github: stepDrafts.github ?? (evidence?.type === "github" ? evidence.value : ""),
    url: stepDrafts.url ?? (evidence?.type === "url" ? evidence.value : ""),
    notes: stepDrafts.notes ?? (evidence?.type === "notes" ? evidence.value : ""),
  };
  const referenceSummary = summaryDraftsByStep[step.id] ?? "";
  const phase = getProductPhase(step.phase);
  const phaseNumber = phase ? PRODUCT_PHASES.findIndex((candidate) => candidate.id === phase.id) + 1 : null;
  const missionStatus = getMissionStatus(plan, step);
  const phaseName = phase?.name || step.phase || "Phase not assigned";
  const statusStyles: Record<typeof missionStatus, string> = {
    completed: "border-emerald-200 bg-emerald-50 text-emerald-800",
    current: "border-emerald-200 bg-emerald-50 text-emerald-800",
    upcoming: "border-zinc-200 bg-zinc-50 text-zinc-600",
    blocked: "border-amber-200 bg-amber-50 text-amber-800",
  };
  const statusLabel = missionStatusLabel(plan, step);
  const pendingDependencies = step.dependsOn.filter((dependencyId) =>
    !plan.steps.some((dependency) => dependency.id === dependencyId && dependency.status === "completed")
  );

  const selectedEvidenceType = EVIDENCE_TYPES.find((type) => type.id === evidenceType) || EVIDENCE_TYPES[0];
  const evidenceValue = values[evidenceType].trim();
  const trimmedSummary = referenceSummary.trim();
  const needsReferenceSummary = evidenceType === "github" || evidenceType === "url";
  const isSubmittingOrReviewing = Boolean(busy || reviewBusy);

  const insertChecklistTemplate = () => {
    const criteria = step.acceptanceCriteria.filter(Boolean);
    const template = criteria.length
      ? criteria.map((criterion) => `- ${criterion}: Implemented and verified`).join("\n")
      : `Completed "${step.title}" and verified the implementation.`;
    setDraftsByStep((previous) => {
      const existing = (previous[step.id]?.notes ?? values.notes ?? "").trim();
      return {
        ...previous,
        [step.id]: {
          ...previous[step.id],
          notes: existing ? `${existing}\n${template}` : template,
        },
      };
    });
  };

  const pdfSlots = pdfDocsByStep[step.id] ?? [null, null];
  const pdfSlotBusy = pdfSlotBusyByStep[step.id] ?? [false, false];
  const pdfError = pdfErrorByStep[step.id] ?? null;
  const slotLabels: [string, string] = [
    step.deliverables?.[0] || "Document 1 (e.g. Product Requirements Document)",
    step.deliverables?.[1] || "Document 2 (e.g. User Journey Mapping Document)",
  ];
  const uploadedDocEntries = pdfSlots
    .map((doc, slotIndex) => (doc ? { doc, slotIndex } : null))
    .filter((entry): entry is { doc: PdfConfidenceAnalysis; slotIndex: number } => entry !== null);
  const combinedPdfQuestions = uploadedDocEntries.flatMap(({ doc, slotIndex }) =>
    doc.questions.map((question) => ({
      key: `${slotIndex}-${question.id}`,
      slotIndex,
      doc,
      question,
    }))
  );

  const stepPdfAnswers = pdfAnswersByStep[step.id] || {};
  const stepPdfValidations = pdfValidationsByStep[step.id] || {};
  const answeredPdfQuestionCount = combinedPdfQuestions.filter(
    (entry) => (stepPdfAnswers[entry.key] || "").trim().length > 0
  ).length;
  const attachedPdfsPayload: NovaAttachedPdfDocumentEvidence[] =
    uploadedDocEntries.length > 0
      ? uploadedDocEntries.map(({ doc, slotIndex }) => ({
          slotIndex,
          deliverableLabel: slotLabels[slotIndex],
          fileName: doc.fileName,
          pageCount: doc.pageCount,
          documentSummary: doc.documentSummary,
          documentExcerpt: doc.documentExcerpt,
          qaChecks: doc.questions.map((question) => {
            const key = `${slotIndex}-${question.id}`;
            const validation = stepPdfValidations[key];
            return {
              question: question.question,
              userAnswer: (stepPdfAnswers[key] || "").trim(),
              ...(validation
                ? { verdict: validation.verdict, feedback: validation.feedback }
                : {}),
            };
          }),
        }))
      : evidence?.attachedPdfs || [];

  const canSubmit = needsReferenceSummary
    ? Boolean(evidenceValue) && Boolean(trimmedSummary) && !isSubmittingOrReviewing
    : (Boolean(evidenceValue) || attachedPdfsPayload.length > 0) && !isSubmittingOrReviewing;

  const handleOneClickSubmitAndReview = () => {
    if (!canSubmit) return;
    if (needsReferenceSummary) {
      const label = evidenceType === "github" ? "GitHub commit" : "Deployment URL";
      onSubmit(step.id, {
        type: "notes",
        value: `${label}: ${evidenceValue}\n\n${trimmedSummary}`,
        ...(attachedPdfsPayload.length > 0 ? { attachedPdfs: attachedPdfsPayload } : {}),
      });
      return;
    }
    const resolvedValue =
      evidenceValue ||
      `Submitted ${attachedPdfsPayload.length} PDF deliverable${attachedPdfsPayload.length === 1 ? "" : "s"} (${attachedPdfsPayload.map((doc) => doc.fileName).join(", ")}) with confidence Q&A validation.`;
    onSubmit(step.id, {
      type: evidenceType,
      value: resolvedValue,
      ...(attachedPdfsPayload.length > 0 ? { attachedPdfs: attachedPdfsPayload } : {}),
    });
  };

  const handlePdfSlotUpload = async (
    slotIndex: 0 | 1,
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (!file.name.toLowerCase().endsWith(".pdf") && file.type !== "application/pdf") {
      setPdfErrorByStep((previous) => ({
        ...previous,
        [step.id]: "Please choose a valid .pdf document from your system.",
      }));
      return;
    }
    if (file.size > 4 * 1024 * 1024) {
      setPdfErrorByStep((previous) => ({
        ...previous,
        [step.id]: "PDF must be 4 MB or smaller for Nova analysis.",
      }));
      return;
    }

    const stepId = step.id;
    setPdfSlotBusyByStep((previous) => {
      const curr = previous[stepId] ?? [false, false];
      const next: [boolean, boolean] = [curr[0], curr[1]];
      next[slotIndex] = true;
      return { ...previous, [stepId]: next };
    });
    setPdfErrorByStep((previous) => ({ ...previous, [stepId]: null }));

    try {
      const formData = new FormData();
      formData.append("file", file);
      if (problemId) formData.append("problemId", problemId);
      formData.append("stepTitle", step.title);
      formData.append("productName", productName);
      formData.append("deliverableLabel", slotLabels[slotIndex]);

      const res = await fetch("/api/nova/pdf-questions", {
        method: "POST",
        credentials: "same-origin",
        body: formData,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Could not analyze this PDF.");
      }

      const nextDoc: PdfConfidenceAnalysis = {
        fileName: data.fileName,
        pageCount: data.pageCount,
        extractedChars: data.extractedChars,
        documentExcerpt: typeof data.documentExcerpt === "string" ? data.documentExcerpt : "",
        documentSummary: data.documentSummary,
        questions: Array.isArray(data.questions) ? data.questions : [],
        source: data.source === "nova" ? "nova" : "extracted",
      };

      setPdfDocsByStep((previous) => {
        const curr = previous[stepId] ?? [null, null];
        const next: [PdfConfidenceAnalysis | null, PdfConfidenceAnalysis | null] = [curr[0], curr[1]];
        next[slotIndex] = nextDoc;
        return { ...previous, [stepId]: next };
      });
      // Reset old typed answers/validations only for questions belonging to the replaced slot.
      setPdfAnswersByStep((previous) => {
        const curr = { ...(previous[stepId] || {}) };
        for (const key of Object.keys(curr)) {
          if (key.startsWith(`${slotIndex}-`)) delete curr[key];
        }
        return { ...previous, [stepId]: curr };
      });
      setPdfValidationsByStep((previous) => {
        const curr = { ...(previous[stepId] || {}) };
        for (const key of Object.keys(curr)) {
          if (key.startsWith(`${slotIndex}-`)) delete curr[key];
        }
        return { ...previous, [stepId]: curr };
      });
      setPdfValidateErrorsByStep((previous) => {
        const curr = { ...(previous[stepId] || {}) };
        for (const key of Object.keys(curr)) {
          if (key.startsWith(`${slotIndex}-`)) delete curr[key];
        }
        return { ...previous, [stepId]: curr };
      });
    } catch (err) {
      setPdfErrorByStep((previous) => ({
        ...previous,
        [stepId]: err instanceof Error ? err.message : "Failed to analyze the uploaded PDF.",
      }));
    } finally {
      setPdfSlotBusyByStep((previous) => {
        const curr = previous[stepId] ?? [false, false];
        const next: [boolean, boolean] = [curr[0], curr[1]];
        next[slotIndex] = false;
        return { ...previous, [stepId]: next };
      });
    }
  };

  const clearPdfSlot = (slotIndex: 0 | 1) => {
    const stepId = step.id;
    setPdfDocsByStep((previous) => {
      const curr = previous[stepId] ?? [null, null];
      const next: [PdfConfidenceAnalysis | null, PdfConfidenceAnalysis | null] = [curr[0], curr[1]];
      next[slotIndex] = null;
      return { ...previous, [stepId]: next };
    });
    setPdfAnswersByStep((previous) => {
      const curr = { ...(previous[stepId] || {}) };
      for (const key of Object.keys(curr)) {
        if (key.startsWith(`${slotIndex}-`)) delete curr[key];
      }
      return { ...previous, [stepId]: curr };
    });
    setPdfValidationsByStep((previous) => {
      const curr = { ...(previous[stepId] || {}) };
      for (const key of Object.keys(curr)) {
        if (key.startsWith(`${slotIndex}-`)) delete curr[key];
      }
      return { ...previous, [stepId]: curr };
    });
  };

  const handleCheckPdfAnswer = async (entry: {
    key: string;
    slotIndex: number;
    doc: PdfConfidenceAnalysis;
    question: PdfConfidenceAnalysis["questions"][number];
  }) => {
    const stepId = step.id;
    const typedAnswer = (pdfAnswersByStep[stepId]?.[entry.key] || "").trim();
    if (!typedAnswer) {
      setPdfValidateErrorsByStep((previous) => ({
        ...previous,
        [stepId]: {
          ...(previous[stepId] || {}),
          [entry.key]: "Please type your answer first so Nova can check it.",
        },
      }));
      return;
    }

    setPdfValidatingByStep((previous) => ({
      ...previous,
      [stepId]: { ...(previous[stepId] || {}), [entry.key]: true },
    }));
    setPdfValidateErrorsByStep((previous) => {
      const curr = { ...(previous[stepId] || {}) };
      delete curr[entry.key];
      return { ...previous, [stepId]: curr };
    });

    try {
      const res = await fetch("/api/nova/pdf-questions/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({
          problemId,
          fileName: entry.doc.fileName,
          question: entry.question.question,
          expectedSignal: entry.question.expectedSignal,
          documentExcerpt: entry.doc.documentExcerpt,
          userAnswer: typedAnswer,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Could not validate your answer.");
      }

      const verdict: PdfAnswerVerdict =
        data.verdict === "accurate" || data.verdict === "partial" || data.verdict === "needs_improvement"
          ? data.verdict
          : "partial";

      setPdfValidationsByStep((previous) => ({
        ...previous,
        [stepId]: {
          ...(previous[stepId] || {}),
          [entry.key]: {
            verdict,
            feedback: data.feedback,
            suggestedAnswer: data.suggestedAnswer,
            source: data.source === "nova" ? "nova" : "evaluated",
          },
        },
      }));
    } catch (err) {
      setPdfValidateErrorsByStep((previous) => ({
        ...previous,
        [stepId]: {
          ...(previous[stepId] || {}),
          [entry.key]: err instanceof Error ? err.message : "Failed to validate answer.",
        },
      }));
    } finally {
      setPdfValidatingByStep((previous) => ({
        ...previous,
        [stepId]: { ...(previous[stepId] || {}), [entry.key]: false },
      }));
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-y-auto bg-white">
      <header className="border-b border-zinc-200 bg-white px-5 py-5 sm:px-7">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[10px] font-medium text-zinc-700">
            {phaseNumber ? `Phase ${phaseNumber}` : "Phase unassigned"} · {phaseName}
          </span>
          {step.role && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10px] font-medium text-emerald-800">
              <Briefcase className="h-3 w-3" />
              {step.role}
            </span>
          )}
          <span className={`rounded-full border px-2.5 py-1 text-[10px] font-semibold ${statusStyles[missionStatus]}`}>
            {statusLabel}
          </span>
          <span className="ml-auto text-[10px] tabular-nums text-zinc-500">
            Mission {stepIndex + 1} of {plan.steps.length} · {progressLabel} complete
          </span>
        </div>
        <div className="mt-4 max-w-3xl">
          <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-700">Mission workspace</p>
          <h1 className="mt-1.5 text-xl font-semibold leading-snug tracking-tight text-zinc-900 sm:text-2xl">{step.title}</h1>
          {step.technicalObjective && (
            <p className="mt-2 max-w-2xl text-[13px] leading-6 text-zinc-700">{step.technicalObjective}</p>
          )}
        </div>
      </header>

      <div className="mx-auto w-full max-w-4xl px-5 pb-10 sm:px-7">
        {pendingDependencies.length > 0 && step.status !== "completed" && (
          <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-[12px] leading-5 text-amber-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <p>
              This mission is blocked until {pendingDependencies
                .map((dependencyId) => plan.steps.find((candidate) => candidate.id === dependencyId)?.title || dependencyId)
                .join(", ")} {pendingDependencies.length === 1 ? "is" : "are"} complete.
            </p>
          </div>
        )}

        <MissionSection icon={Target} title="Mission objective">
          {step.technicalObjective || "The saved plan does not specify an objective for this mission."}
        </MissionSection>

        <MissionSection icon={Lightbulb} title="Why this matters">
          {step.explanation || "The saved plan does not include additional context for this mission."}
        </MissionSection>

        <MissionSection icon={Briefcase} title="Your responsibilities">
          {step.role
            ? `As the ${step.role}, you are responsible for completing this mission, meeting its acceptance criteria, and providing evidence of the work.`
            : "The saved plan does not assign a professional role. You are responsible for completing the objective and providing evidence of the work."}
        </MissionSection>

        <MissionSection icon={ListOrdered} title="Execution guide · expandable beginner tasks">
          {step.proposedChanges.length > 0 ? (
            <div className="space-y-2.5">
              <p className="text-[11px] text-zinc-500">
                Click any task below to expand a beginner explanation, step-by-step instructions, and an example for {productName}.
              </p>
              <ol className="space-y-2">
                {step.proposedChanges.map((instruction, index) => {
                  const taskExpandedMap = expandedTasksByStep[step.id] || {};
                  const isOpen =
                    taskExpandedMap[index] ??
                    (focusedTaskIndex !== null ? focusedTaskIndex === index : index === 0);
                  const isDone = step.status === "completed" || completedTaskSet.has(index);
                  const guide = resolveTaskGuide(step, instruction, index, productName);

                  return (
                    <li
                      key={`${step.id}-guide-${index}`}
                      className={`overflow-hidden rounded-lg border transition-colors ${
                        isDone
                          ? "border-emerald-200 bg-emerald-50/30"
                          : isOpen
                          ? "border-emerald-300 bg-white shadow-xs"
                          : "border-zinc-200 bg-zinc-50/50 hover:border-zinc-300"
                      }`}
                    >
                      <div className="flex items-start gap-2.5 px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => toggleTaskDone(index)}
                          aria-label={`Mark task ${index + 1} complete`}
                          className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border transition-colors ${
                            isDone
                              ? "border-emerald-600 bg-emerald-600 text-white"
                              : "border-zinc-300 bg-white text-zinc-500 hover:border-emerald-500"
                          }`}
                        >
                          {isDone ? <Check className="h-3 w-3" /> : <span className="text-[10px] font-semibold">{index + 1}</span>}
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            setExpandedTasksByStep((previous) => ({
                              ...previous,
                              [step.id]: { ...(previous[step.id] || {}), [index]: !isOpen },
                            }))
                          }
                          aria-expanded={isOpen}
                          className="flex min-w-0 flex-1 items-start justify-between gap-2 text-left"
                        >
                          <span className={`text-[12px] font-medium leading-5 ${isDone ? "line-through text-zinc-500" : "text-zinc-900"}`}>
                            {instruction}
                          </span>
                          <ChevronDown
                            className={`mt-1 h-4 w-4 shrink-0 text-zinc-500 transition-transform ${
                              isOpen ? "rotate-180" : ""
                            }`}
                          />
                        </button>
                      </div>

                      {isOpen && (
                        <div className="border-t border-zinc-200/80 bg-zinc-50/70 px-4 py-3 text-[12px] leading-5 space-y-2.5">
                          <div>
                            <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                              <BookOpen className="h-3 w-3" />
                              What this means (simple explanation)
                            </p>
                            <p className="mt-1 text-zinc-700">{guide.beginnerExplanation}</p>
                          </div>

                          {guide.howToSteps.length > 0 && (
                            <div>
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                                How to do it step by step
                              </p>
                              <ul className="mt-1 list-disc space-y-1 pl-4 text-zinc-700">
                                {guide.howToSteps.map((sub, subIdx) => (
                                  <li key={`${step.id}-sub-${index}-${subIdx}`}>{sub}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {guide.example && (
                            <div className="rounded-md border border-emerald-200/80 bg-white px-3 py-2 text-[11px] text-zinc-700">
                              <span className="font-semibold text-emerald-800">Example: </span>
                              {guide.example}
                            </div>
                          )}

                          {onAskNovaExplain && (
                            <button
                              type="button"
                              onClick={() =>
                                onAskNovaExplain(
                                  `I'm a beginner working on "${step.title}" for ${productName}. Please explain task ${index + 1} ("${instruction}") in simple layman terms with a short beginner example I can follow.`,
                                  step
                                )
                              }
                              className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 transition-colors hover:bg-emerald-50"
                            >
                              <Sparkles className="h-3 w-3 text-emerald-600" />
                              Ask Nova for a detailed walkthrough
                            </button>
                          )}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>
          ) : step.validationMethod ? (
            <p>{step.validationMethod}</p>
          ) : (
            <p className="text-zinc-500">The saved plan does not include an execution guide yet.</p>
          )}
        </MissionSection>

        <MissionSection icon={Wrench} title="Tools and resources">
          {step.relevantFiles.length > 0 ? (
            <ul className="flex flex-wrap gap-2">
              {step.relevantFiles.map((file) => (
                <li key={file} className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 font-mono text-[11px] text-emerald-800">
                  <FileText className="h-3 w-3 text-zinc-500" />
                  {file}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-zinc-500">No tools or project files were specified in the saved plan.</p>
          )}
        </MissionSection>

        <MissionSection icon={ArrowUpRight} title="Expected outcome">
          {step.deliverables?.length ? (
            <p>This mission is expected to produce: {step.deliverables.join("; ")}.</p>
          ) : (
            <p className="text-zinc-500">The saved plan does not specify a mission-specific expected outcome.</p>
          )}
        </MissionSection>

        <MissionSection icon={ClipboardCheck} title="Acceptance criteria">
          {step.acceptanceCriteria.length > 0 ? (
            <ul className="space-y-2.5">
              {step.acceptanceCriteria.map((criterion, index) => (
                <li key={`${step.id}-criterion-${index}`} className="flex items-start gap-2.5">
                  <Circle className="mt-1 h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  <span>{criterion}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-zinc-500">No acceptance criteria were supplied in the saved plan.</p>
          )}
        </MissionSection>

        <MissionSection icon={Package} title="Deliverables · click 'What is this?' if unfamiliar">
          {step.deliverables?.length ? (
            <ul className="space-y-2.5">
              {step.deliverables.map((deliverable, index) => {
                const delivOpen = Boolean(expandedDeliverablesByStep[step.id]?.[index]);
                const guide = explainDeliverableForBeginner(deliverable, step, productName);
                return (
                  <li
                    key={`${step.id}-deliverable-${index}`}
                    className="rounded-lg border border-zinc-200 bg-zinc-50/50 px-3 py-2.5"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
                        <span className="font-medium text-zinc-800">{deliverable}</span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedDeliverablesByStep((previous) => ({
                            ...previous,
                            [step.id]: { ...(previous[step.id] || {}), [index]: !delivOpen },
                          }))
                        }
                        aria-expanded={delivOpen}
                        className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-white px-2.5 py-1 text-[10px] font-medium text-emerald-800 transition-colors hover:bg-emerald-50"
                      >
                        <HelpCircle className="h-3 w-3 text-emerald-600" />
                        <span>{delivOpen ? "Hide guide" : "What is this?"}</span>
                      </button>
                    </div>

                    {delivOpen && (
                      <div className="mt-2.5 space-y-2 border-t border-zinc-200/80 pt-2.5 text-[12px] leading-5">
                        <p className="text-zinc-700">{guide.plainMeaning}</p>
                        <div className="rounded-md border border-emerald-200/80 bg-white px-3 py-2">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                            {guide.templateTitle}
                          </p>
                          <ul className="mt-1 space-y-1 text-[11px] text-zinc-700">
                            {guide.templateLines.map((line, lineIdx) => (
                              <li key={`${step.id}-deliv-tpl-${index}-${lineIdx}`}>{line}</li>
                            ))}
                          </ul>
                        </div>
                        {onAskNovaExplain && (
                          <button
                            type="button"
                            onClick={() =>
                              onAskNovaExplain(
                                `I don't know what "${deliverable}" is yet. Can you explain it in very simple beginner terms and write a short sample outline tailored for ${productName}?`,
                                step
                              )
                            }
                            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 bg-white px-2.5 py-1.5 text-[11px] font-medium text-emerald-800 transition-colors hover:bg-emerald-50"
                          >
                            <Sparkles className="h-3 w-3 text-emerald-600" />
                            Ask Nova for a tailored example
                          </button>
                        )}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-zinc-500">No deliverables were specified in the saved plan.</p>
          )}
        </MissionSection>

        <section className="py-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-700">
              <Upload className="h-3.5 w-3.5 text-emerald-600" />
              Submit your work
            </h2>
            <ReviewBadge status={evidence?.reviewStatus || "not_submitted"} />
          </div>
          <p className="mt-2 text-[12px] leading-5 text-zinc-600">
            Describe what you built or attach a commit/URL with verification notes. Nova reviews your submission immediately and unlocks the next mission on approval.
          </p>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Submission evidence type">
              {EVIDENCE_TYPES.map(({ id, label }) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={evidenceType === id}
                  onClick={() => setEvidenceTypesByStep((previous) => ({ ...previous, [step.id]: id }))}
                  className={`rounded-md px-3 py-2 text-[11px] font-medium transition-colors ${
                    evidenceType === id
                      ? "bg-emerald-50 text-emerald-800 ring-1 ring-inset ring-emerald-200"
                      : "text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {evidenceType === "notes" && step.acceptanceCriteria.length > 0 && (
              <button
                type="button"
                onClick={insertChecklistTemplate}
                className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-[11px] font-medium text-zinc-700 transition-colors hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
              >
                <ListChecks className="h-3.5 w-3.5 text-emerald-600" />
                Use checklist template
              </button>
            )}
          </div>

          {evidenceType === "notes" ? (
            <textarea
              value={values.notes}
              maxLength={2000}
              onChange={(event) => setDraftsByStep((previous) => ({
                ...previous,
                [step.id]: { ...previous[step.id], notes: event.target.value },
              }))}
              aria-label={selectedEvidenceType.label}
              placeholder={selectedEvidenceType.placeholder}
              rows={4}
              className="mt-3 w-full resize-y rounded-md border border-zinc-300 bg-white px-3 py-2.5 text-[12px] leading-5 text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-emerald-500"
            />
          ) : (
            <div className="mt-3 space-y-2.5">
              <input
                value={values[evidenceType]}
                onChange={(event) => setDraftsByStep((previous) => ({
                  ...previous,
                  [step.id]: { ...previous[step.id], [evidenceType]: event.target.value },
                }))}
                aria-label={selectedEvidenceType.label}
                placeholder={selectedEvidenceType.placeholder}
                type={evidenceType === "url" ? "url" : "text"}
                className="w-full rounded-md border border-zinc-300 bg-white px-3 py-2.5 font-mono text-[12px] text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-emerald-500"
              />
              <textarea
                value={referenceSummary}
                maxLength={2000}
                onChange={(event) =>
                  setSummaryDraftsByStep((previous) => ({
                    ...previous,
                    [step.id]: event.target.value,
                  }))
                }
                aria-label="Verification notes"
                placeholder="Briefly describe what this commit/URL implements for each acceptance criterion above (required so Nova can verify it)"
                rows={3}
                className="w-full resize-y rounded-md border border-zinc-300 bg-white px-3 py-2.5 text-[12px] leading-5 text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-emerald-500"
              />
            </div>
          )}

          <div className="mt-3 rounded-lg border border-zinc-200 bg-zinc-50/70 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[11px] font-medium text-zinc-700">
                <FileText className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
                <span>
                  Upload both project PDFs (4 questions generated per doc, 8 questions total) and answer them below to verify your confidence.
                </span>
              </div>
              {uploadedDocEntries.length > 0 && (
                <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                  {combinedPdfQuestions.length} / 8 Questions Ready · {answeredPdfQuestionCount} Answered
                </span>
              )}
            </div>

            <input
              ref={pdfSlot0InputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={(event) => void handlePdfSlotUpload(0, event)}
              className="hidden"
              aria-label={`Upload PDF for ${slotLabels[0]}`}
            />
            <input
              ref={pdfSlot1InputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={(event) => void handlePdfSlotUpload(1, event)}
              className="hidden"
              aria-label={`Upload PDF for ${slotLabels[1]}`}
            />

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              {([0, 1] as const).map((slotIndex) => {
                const uploaded = pdfSlots[slotIndex];
                const isSlotBusy = pdfSlotBusy[slotIndex];
                const inputRef = slotIndex === 0 ? pdfSlot0InputRef : pdfSlot1InputRef;
                return (
                  <div
                    key={slotIndex}
                    className={`rounded-md border p-2.5 transition-colors ${
                      uploaded ? "border-emerald-200 bg-white" : "border-zinc-200 bg-white/80"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                          Document {slotIndex + 1} · 4 Questions
                        </p>
                        <p className="truncate text-[11px] font-medium text-zinc-800" title={slotLabels[slotIndex]}>
                          {slotLabels[slotIndex]}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => inputRef.current?.click()}
                        disabled={isSlotBusy}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-md border border-emerald-600/40 bg-white px-2.5 py-1 text-[11px] font-semibold text-emerald-800 transition-colors hover:border-emerald-600 hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isSlotBusy ? (
                          <Loader2 className="h-3 w-3 animate-spin text-emerald-700" />
                        ) : (
                          <Upload className="h-3 w-3 text-emerald-700" />
                        )}
                        {isSlotBusy ? "Analyzing…" : uploaded ? "Replace PDF" : "Upload PDF"}
                      </button>
                    </div>
                    {uploaded && (
                      <div className="mt-2 flex items-center justify-between gap-2 rounded bg-emerald-50/70 px-2 py-1 text-[10px] text-emerald-900">
                        <span className="truncate font-mono">
                          {uploaded.fileName} · {uploaded.pageCount}{" "}
                          {uploaded.pageCount === 1 ? "page" : "pages"}
                        </span>
                        <button
                          type="button"
                          onClick={() => clearPdfSlot(slotIndex)}
                          aria-label={`Remove Document ${slotIndex + 1}`}
                          className="shrink-0 rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {pdfError && (
              <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-5 text-rose-800">
                {pdfError}
              </p>
            )}

            {uploadedDocEntries.length > 0 && (
              <div className="rounded-md border border-emerald-200 bg-white p-3.5 space-y-3">
                <div className="space-y-1.5 border-b border-zinc-100 pb-2.5">
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-emerald-800">
                    <Sparkles className="h-3 w-3 text-emerald-600" />
                    Nova PDF Confidence Check ({combinedPdfQuestions.length} Questions)
                  </span>
                  {uploadedDocEntries.map(({ doc, slotIndex }) => (
                    <p key={slotIndex} className="text-[11px] leading-5 text-zinc-700">
                      <span className="font-semibold text-zinc-900">
                        Doc {slotIndex + 1} ({doc.fileName}):
                      </span>{" "}
                      {doc.documentSummary}
                    </p>
                  ))}
                </div>

                <ol className="space-y-3">
                  {combinedPdfQuestions.map((entry, idx) => {
                    const userAnswer = pdfAnswersByStep[step.id]?.[entry.key] ?? "";
                    const validation = pdfValidationsByStep[step.id]?.[entry.key];
                    const isValidating = Boolean(pdfValidatingByStep[step.id]?.[entry.key]);
                    const validateErr = pdfValidateErrorsByStep[step.id]?.[entry.key];

                    const verdictStyles: Record<PdfAnswerVerdict, { label: string; className: string }> = {
                      accurate: {
                        label: "Verified Accurate",
                        className: "border-emerald-200 bg-emerald-50 text-emerald-800",
                      },
                      partial: {
                        label: "Partially Covered",
                        className: "border-amber-200 bg-amber-50 text-amber-800",
                      },
                      needs_improvement: {
                        label: "Needs Revision",
                        className: "border-rose-200 bg-rose-50 text-rose-800",
                      },
                    };

                    return (
                      <li
                        key={entry.key}
                        className="rounded-md border border-zinc-200/90 bg-zinc-50/60 p-3 text-[12px] leading-5 space-y-2"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800">
                            Q{idx + 1} · Doc {entry.slotIndex + 1} · {entry.question.focusArea}
                          </span>
                          {validation && (
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                                verdictStyles[validation.verdict].className
                              }`}
                            >
                              {verdictStyles[validation.verdict].label}
                            </span>
                          )}
                        </div>

                        <p className="font-medium text-zinc-900">{entry.question.question}</p>
                        <p className="text-[11px] text-zinc-500">{entry.question.whyItMatters}</p>

                        <textarea
                          value={userAnswer}
                          onChange={(event) =>
                            setPdfAnswersByStep((previous) => ({
                              ...previous,
                              [step.id]: {
                                ...(previous[step.id] || {}),
                                [entry.key]: event.target.value,
                              },
                            }))
                          }
                          rows={2}
                          placeholder="Type your answer based on your uploaded PDF…"
                          aria-label={`Answer for Question ${idx + 1}`}
                          className="w-full resize-y rounded-md border border-zinc-300 bg-white px-2.5 py-2 text-[12px] leading-5 text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-emerald-500"
                        />

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => void handleCheckPdfAnswer(entry)}
                            disabled={isValidating || !userAnswer.trim()}
                            className="inline-flex items-center gap-1.5 rounded-md border border-emerald-600 bg-white px-3 py-1.5 text-[11px] font-semibold text-emerald-800 transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-45"
                          >
                            {isValidating ? (
                              <Loader2 className="h-3 w-3 animate-spin text-emerald-700" />
                            ) : (
                              <CheckCircle2 className="h-3 w-3 text-emerald-700" />
                            )}
                            {isValidating ? "Checking answer…" : validation ? "Re-check Answer" : "Check Answer"}
                          </button>
                        </div>

                        {validateErr && (
                          <p role="alert" className="rounded border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
                            {validateErr}
                          </p>
                        )}

                        {validation && (
                          <div className="space-y-1.5 rounded-md border border-zinc-200 bg-white p-2.5 text-[11px] leading-5">
                            <p className="text-zinc-800">
                              <span className="font-semibold text-zinc-900">Nova Validation: </span>
                              {validation.feedback}
                            </p>
                            <p className="rounded border border-emerald-200/70 bg-emerald-50/50 px-2.5 py-1.5 text-emerald-950">
                              <span className="font-semibold text-emerald-800">Suggested Answer: </span>
                              {validation.suggestedAnswer}
                            </p>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={handleOneClickSubmitAndReview}
            disabled={!canSubmit}
            className="mt-3 inline-flex items-center gap-2 rounded-md bg-emerald-600 px-4 py-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {isSubmittingOrReviewing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {isSubmittingOrReviewing ? "Submitting & reviewing…" : evidence ? "Resubmit & Review" : "Submit & Review"}
          </button>

          {submissionError && (
            <p role="alert" className="mt-3 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-[11px] leading-5 text-rose-800">
              {submissionError}
            </p>
          )}

          {evidence && (
            <div className="mt-4 border-l-2 border-emerald-700/70 pl-3">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
                Submitted <time dateTime={evidence.submittedAt}>{evidence.submittedAt}</time>
              </p>
              <p className="mt-1 whitespace-pre-wrap break-words font-mono text-[11px] text-zinc-800">{evidence.value}</p>
              {evidence.attachedPdfs && evidence.attachedPdfs.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {evidence.attachedPdfs.map((pdf, index) => {
                    const answeredCount = (pdf.qaChecks || []).filter(
                      (qa) => qa.userAnswer && qa.userAnswer.trim().length > 0
                    ).length;
                    return (
                      <span
                        key={`${pdf.fileName}-${index}`}
                        className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50/60 px-2 py-0.5 text-[10px] font-medium text-emerald-900"
                      >
                        {pdf.fileName} · {answeredCount}/{pdf.qaChecks?.length || 0} Q&amp;As
                      </span>
                    );
                  })}
                </div>
              )}
              {evidence.feedback && (
                <p
                  className={`mt-2 text-[11px] leading-5 ${
                    evidence.reviewStatus === "approved"
                      ? "font-medium text-emerald-700"
                      : "text-amber-800"
                  }`}
                >
                  {evidence.feedback}
                </p>
              )}
              {evidence.reviewStatus === "submitted" && (
                <button
                  type="button"
                  onClick={() => onReview(step.id)}
                  disabled={reviewBusy}
                  className="mt-3 inline-flex items-center gap-2 rounded-md border border-emerald-600 px-3.5 py-2 text-[11px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {reviewBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ClipboardCheck className="h-3.5 w-3.5" />}
                  {reviewBusy ? "Reviewing evidence…" : "Request review"}
                </button>
              )}
            </div>
          )}

          {step.validation && (
            <div className="mt-4 rounded-md border border-zinc-200 bg-zinc-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-600">Latest server validation</p>
                <span className={step.validation.outcome === "PASSED" ? "text-[10px] font-semibold text-emerald-700" : "text-[10px] font-semibold text-amber-800"}>
                  {step.validation.outcome.replace("_", " ")}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-5 text-zinc-700">{step.validation.summary}</p>
              {step.validation.failedChecks.length > 0 && (
                <ul className="mt-2 space-y-1 text-[11px] text-rose-700">
                  {step.validation.failedChecks.map((failure, index) => <li key={`failed-${index}`}>• {failure}</li>)}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

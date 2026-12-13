"use client";

import { Check, ChevronDown, Copy, Loader2, RotateCcw, X } from "lucide-react";
import { useState } from "react";
import { highlightCode } from "@/components/journey/buildos/NovaConversation";
import type { NovaImplementationPlan, NovaImplementationStep } from "@/lib/nova/implementationPlan";
import { getMissionStatus, getProductPhase, PRODUCT_PHASES } from "@/components/journey/buildos/roadmap";

export type NovaMode = "PLAN" | "BUILD" | "UNDERSTAND" | "DEBUG" | "VERIFY";
export type ProposalStatus = "pending" | "applied" | "rejected";

const IMPLEMENTATION_STATUS_LABELS: Record<string, string> = {
  planned: "Planned",
  ready_for_review: "Ready for review",
  awaiting_approval: "Awaiting approval",
  approved: "Approved",
  executing: "Executing",
  completed: "Completed",
  validation_failed: "Validation failed",
  blocked: "Blocked",
  rejected: "Rejected",
};

export function NovaImplementationPlanCard({
  plan,
}: {
  plan: NovaImplementationPlan;
}) {
  return (
    <section className="overflow-hidden rounded-md border border-emerald-900/70 bg-[#0E1510]" aria-label="Feature implementation plan">
      <header className="border-b border-emerald-950/80 px-3 py-2">
        <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-300">Feature implementation plan</p>
        <p className="mt-1 text-[12px] font-medium text-zinc-100">{plan.objective}</p>
        {plan.expectedOutcome && <p className="mt-1 text-[11px] text-zinc-400">Expected: {plan.expectedOutcome}</p>}
      </header>
      {(plan.existingFindings.length > 0 || plan.risks.length > 0) && (
        <div className="grid gap-2 border-b border-[#252D27] px-3 py-2 text-[10px] text-zinc-400 sm:grid-cols-2">
          {plan.existingFindings.length > 0 && (
            <div>
              <p className="font-semibold text-zinc-300">Existing implementation</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">{plan.existingFindings.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
            </div>
          )}
          {plan.risks.length > 0 && (
            <div>
              <p className="font-semibold text-zinc-300">Risks</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-4">{plan.risks.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
            </div>
          )}
        </div>
      )}
      <ol className="divide-y divide-[#252D27]">
        {plan.steps.map((step, index) => (
          <li key={step.id} className={`px-3 py-2.5 ${plan.currentStepId === step.id ? "bg-[#142019]" : ""}`}>
            <div className="flex items-start justify-between gap-2">
              <p className="text-[11px] font-semibold text-zinc-100">{index + 1}. {step.title}</p>
              <span className="shrink-0 rounded bg-[#222820] px-1.5 py-0.5 text-[9px] font-medium text-emerald-200">
                {IMPLEMENTATION_STATUS_LABELS[step.status] || "Planned"}
              </span>
            </div>
            {step.explanation && <p className="mt-1 text-[10px] leading-relaxed text-zinc-400">{step.explanation}</p>}
            {step.technicalObjective && <p className="mt-1 text-[10px] text-zinc-300"><span className="font-semibold">Objective:</span> {step.technicalObjective}</p>}
            {step.relevantFiles.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-1">
                {step.relevantFiles.map((file) => <code key={file} className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[9px] text-emerald-200">{file}</code>)}
              </div>
            )}
            {step.acceptanceCriteria.length > 0 && (
              <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[10px] text-zinc-400">
                {step.acceptanceCriteria.map((criterion, criterionIndex) => <li key={`${step.id}-${criterionIndex}`}>{criterion}</li>)}
              </ul>
            )}
            {step.validationMethod && <p className="mt-1 text-[10px] text-zinc-500">Verify: {step.validationMethod}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

type DiffLine = {
  kind: "context" | "added" | "removed";
  text: string;
};

const MODES: Array<{ id: NovaMode; label: string; description: string }> = [
  { id: "PLAN", label: "Plan", description: "Break down a feature into steps, files, and acceptance criteria." },
  { id: "BUILD", label: "Build", description: "Create a small code proposal for you to review before applying." },
  { id: "UNDERSTAND", label: "Understand", description: "Explain the code and concepts in the context of this project." },
  { id: "DEBUG", label: "Debug", description: "Analyze the error and distinguish evidence from possible causes." },
];

export function NovaModeSelector({
  value,
  onChange,
  disabled,
}: {
  value: NovaMode;
  onChange: (mode: NovaMode) => void;
  disabled?: boolean;
}) {
  const activeMode = MODES.find((mode) => mode.id === value) || MODES[2];

  return (
    <div className="border-b border-[#252D27] bg-[#101310]">
      <div className="grid grid-cols-4 gap-1 px-2 pt-2" role="group" aria-label="Nova mode">
        {MODES.map((mode) => (
          <button
            key={mode.id}
            type="button"
            aria-pressed={value === mode.id}
            disabled={disabled}
            onClick={() => onChange(mode.id)}
            className={`rounded px-1 py-1.5 text-[10px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
              value === mode.id
                ? "bg-[#1B241D] text-[#86EFAC] ring-1 ring-inset ring-[#31543A]"
                : "text-[#9CA3AF] hover:bg-[#191E1A] hover:text-[#F3F4F6]"
            }`}
          >
            {mode.label}
          </button>
        ))}
      </div>
      <p className="px-3 py-2 text-[10px] leading-relaxed text-[#9CA3AF]">{activeMode.description}</p>
    </div>
  );
}

export function CodeProposal({
  filePath,
  code,
  baseContent,
  status,
  baseError,
  applying,
  onApply,
  onReject,
  onRequestRevision,
}: {
  filePath: string;
  code: string;
  baseContent: string | null | undefined;
  status: ProposalStatus;
  baseError?: string;
  applying: boolean;
  onApply: () => void;
  onReject: () => void;
  onRequestRevision: () => void;
}) {
  const [copied, setCopied] = useState(false);
  const nextLines = code.replace(/\r\n/g, "\n").split("\n");
  const oldLines = (baseContent ?? "").replace(/\r\n/g, "\n").split("\n");
  const comparisonAvailable = baseContent !== undefined && !baseError;
  const diff = comparisonAvailable
    ? buildDiff(oldLines, nextLines, baseContent !== null)
    : nextLines.map((text) => ({ kind: "context" as const, text }));
  const added = diff.filter((line) => line.kind === "added").length;
  const removed = diff.filter((line) => line.kind === "removed").length;

  const copyProposal = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch (error) {
      console.error("[Nova] Could not copy proposed code.", error);
    }
  };

  return (
    <section className="overflow-hidden rounded-md border border-emerald-200 bg-white" aria-label={`Code proposal for ${filePath}`}>
      <header className="flex items-center justify-between gap-2 border-b border-zinc-200 px-3 py-2">
        <div className="min-w-0">
          <p className="truncate font-mono text-[11px] font-semibold text-zinc-800">{filePath}</p>
          <p className="mt-1 text-[10px] text-zinc-500">
            {baseError ? "Comparison unavailable" : baseContent === undefined ? "Loading current file…" : baseContent === null ? "New file" : "Change proposal"}
            {comparisonAvailable && (
              <span className="ml-2">
                <span className="text-emerald-700">+{added}</span>
                <span className="ml-1 text-rose-700">−{removed}</span>
              </span>
            )}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => void copyProposal()}
            className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] text-[#9CA3AF] hover:bg-[#1B211D] hover:text-[#F3F4F6]"
            aria-label={copied ? `Copied ${filePath}` : `Copy ${filePath}`}
          >
            {copied ? <Check className="h-3 w-3 text-[#86EFAC]" /> : <Copy className="h-3 w-3" />}
            {copied ? "Copied" : "Copy"}
          </button>
          <span className={`rounded px-1.5 py-1 text-[9px] font-semibold uppercase tracking-wide ${
            status === "applied"
              ? "bg-emerald-100 text-emerald-800"
              : status === "rejected"
              ? "bg-rose-100 text-rose-800"
              : "bg-zinc-100 text-zinc-700"
          }`}>
            {status === "applied" ? "Applied" : status === "rejected" ? "Rejected" : "Awaiting review"}
          </span>
        </div>
      </header>

      <div className="max-h-64 overflow-auto bg-zinc-50 py-1 font-mono text-[10px] leading-5">
        {baseContent === undefined && !baseError ? (
          <div className="flex items-center gap-2 px-3 py-4 text-zinc-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading current file for comparison…
          </div>
        ) : baseError ? (
          <div className="p-3 text-[10px] text-amber-800">
            {baseError}
            <pre className="mt-2 whitespace-pre-wrap text-zinc-700">{code}</pre>
          </div>
        ) : diff.map((line, index) => (
          <div
            key={`${index}-${line.kind}`}
            className={`flex min-h-5 whitespace-pre ${
              line.kind === "added"
                ? "bg-emerald-50 text-emerald-900"
                : line.kind === "removed"
                ? "bg-rose-50 text-rose-900"
                : "text-zinc-600"
            }`}
          >
            <span className="w-7 shrink-0 select-none pr-2 text-right opacity-70">
              {line.kind === "added" ? "+" : line.kind === "removed" ? "−" : " "}
            </span>
            <span className="min-w-0 pr-3">{highlightCode(line.text || " ")}</span>
          </div>
        ))}
      </div>

      <footer className="flex flex-wrap items-center gap-2 border-t border-zinc-200 p-2">
        {status === "applied" ? (
          <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium text-emerald-800">
            <Check className="h-3.5 w-3.5" />
            Applied to the workspace
          </div>
        ) : status === "rejected" ? (
          <div className="flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium text-rose-800">
            <X className="h-3.5 w-3.5" />
            Rejected — workspace unchanged
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={onApply}
              disabled={applying || baseContent === undefined || Boolean(baseError)}
              className="inline-flex items-center gap-1.5 rounded bg-emerald-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition-colors hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {applying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
              {applying ? "Applying…" : "Apply changes"}
            </button>
            <button
              type="button"
              onClick={onReject}
              disabled={applying}
              className="inline-flex items-center gap-1.5 rounded border border-zinc-300 px-2.5 py-1.5 text-[11px] text-zinc-700 hover:bg-zinc-50 disabled:opacity-50"
            >
              <X className="h-3.5 w-3.5" />
              Reject
            </button>
            <button
              type="button"
              onClick={onRequestRevision}
              disabled={applying}
              className="inline-flex items-center gap-1.5 rounded px-2 py-1.5 text-[11px] text-zinc-600 hover:bg-zinc-50 hover:text-zinc-900 disabled:opacity-50"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Request revision
            </button>
          </>
        )}
      </footer>
    </section>
  );
}

function buildDiff(oldLines: string[], nextLines: string[], hasBase: boolean): DiffLine[] {
  if (!hasBase) return nextLines.map((text) => ({ kind: "added", text }));

  const n = oldLines.length;
  const m = nextLines.length;
  if (n * m > 120_000) {
    return [
      ...oldLines.map((text) => ({ kind: "removed" as const, text })),
      ...nextLines.map((text) => ({ kind: "added" as const, text })),
    ];
  }

  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      table[i][j] = oldLines[i] === nextLines[j]
        ? table[i + 1][j + 1] + 1
        : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (oldLines[i] === nextLines[j]) {
      result.push({ kind: "context", text: oldLines[i++] });
      j++;
    } else if (table[i + 1][j] >= table[i][j + 1]) {
      result.push({ kind: "removed", text: oldLines[i++] });
    } else {
      result.push({ kind: "added", text: nextLines[j++] });
    }
  }
  while (i < n) result.push({ kind: "removed", text: oldLines[i++] });
  while (j < m) result.push({ kind: "added", text: nextLines[j++] });
  return result;
}

export function NovaImplementationRoadmap({
  plan,
  onSelectStep,
  onSelectTask,
  selectedStepId,
  completedTasksByStep,
}: {
  plan: NovaImplementationPlan | null;
  onSelectStep: (step: NovaImplementationStep) => void;
  onSelectTask?: (step: NovaImplementationStep, taskIndex: number) => void;
  selectedStepId?: string;
  completedTasksByStep?: Record<string, number[]>;
  onAskNova?: (step: NovaImplementationStep) => void;
}) {
  const [expandedPhases, setExpandedPhases] = useState<Record<string, boolean>>({});
  const [expandedMissions, setExpandedMissions] = useState<Record<string, boolean>>({});
  const steps = plan?.steps || [];
  const currentStep = steps.find((step) => step.id === plan?.currentStepId);
  const currentPhase = getProductPhase(currentStep?.phase);
  const phaseGroups = PRODUCT_PHASES.map((phase) => ({
    ...phase,
    steps: steps
      .map((step, index) => ({ step, index }))
      .filter(({ step }) => getProductPhase(step.phase)?.id === phase.id),
  }));
  const unassignedSteps = steps
    .map((step, index) => ({ step, index }))
    .filter(({ step }) => !getProductPhase(step.phase));

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-3">
        {phaseGroups.map(({ id, name, steps: phaseSteps }, phaseIndex) => {
          const phaseCompleted = phaseSteps.filter(({ step }) => step.status === "completed").length;
          const phaseRoles = Array.from(new Set(phaseSteps.map(({ step }) => step.role).filter(Boolean))) as string[];
          const isPhaseOpen = expandedPhases[id] ?? currentPhase?.id === id;
          const percentage = phaseSteps.length
            ? Math.round((phaseCompleted / phaseSteps.length) * 100)
            : null;
          const phaseMissionRows = phaseSteps.map(({ step, index }) => {
            const status = plan ? getMissionStatus(plan, step) : "upcoming";
            const isSelected = step.id === selectedStepId;
            const hasTasks = step.proposedChanges.length > 0;
            const isMissionOpen = expandedMissions[step.id] ?? isSelected;
            const completedIndices = new Set(completedTasksByStep?.[step.id] || []);
            const statusStyles: Record<typeof status, string> = {
              completed: "text-emerald-700",
              current: "text-emerald-800",
              upcoming: "text-zinc-500",
              blocked: "text-amber-700",
            };
            const statusLabel = status.charAt(0).toUpperCase() + status.slice(1);
            return (
              <li key={step.id} className="space-y-1">
                <div
                  className={`flex items-start gap-1 rounded-md transition-colors ${
                    isSelected
                      ? "bg-emerald-50 text-zinc-900 ring-1 ring-inset ring-emerald-200"
                      : "text-zinc-700 hover:bg-zinc-50"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => onSelectStep(step)}
                    aria-current={isSelected ? "step" : undefined}
                    className="group flex min-w-0 flex-1 items-start gap-2.5 px-2.5 py-2 text-left"
                  >
                    <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border text-[9px] font-bold ${
                      status === "completed"
                        ? "border-emerald-600 bg-emerald-600 text-white"
                        : status === "current"
                        ? "border-emerald-600 text-emerald-700"
                        : status === "blocked"
                        ? "border-amber-500 text-amber-700"
                        : "border-zinc-300 text-zinc-500"
                    }`}>
                      {status === "completed" ? <Check className="h-2.5 w-2.5" /> : status === "blocked" ? "!" : index + 1}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-[11px] font-medium leading-snug ${isSelected ? "text-emerald-900" : "text-zinc-800"}`}>
                        {step.title}
                      </span>
                      <span className={`mt-1 block text-[9px] ${statusStyles[status]}`}>
                        {statusLabel}{step.role ? ` · ${step.role}` : ""}{hasTasks ? ` · ${step.proposedChanges.length} tasks` : ""}
                      </span>
                    </span>
                  </button>
                  {hasTasks && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setExpandedMissions((previous) => ({ ...previous, [step.id]: !isMissionOpen }));
                      }}
                      aria-label={isMissionOpen ? `Collapse tasks for ${step.title}` : `Expand tasks for ${step.title}`}
                      aria-expanded={isMissionOpen}
                      className="mt-1.5 mr-1.5 shrink-0 rounded p-1 text-zinc-400 hover:bg-zinc-200/70 hover:text-zinc-700"
                    >
                      <ChevronDown className={`h-3.5 w-3.5 transition-transform ${isMissionOpen ? "rotate-180" : ""}`} />
                    </button>
                  )}
                </div>

                {hasTasks && isMissionOpen && (
                  <ol className="ml-6 space-y-1 border-l border-zinc-200 pl-2.5 py-0.5">
                    {step.proposedChanges.map((taskText, taskIdx) => {
                      const taskDone = status === "completed" || completedIndices.has(taskIdx);
                      return (
                        <li key={`${step.id}-task-${taskIdx}`}>
                          <button
                            type="button"
                            onClick={() => (onSelectTask ? onSelectTask(step, taskIdx) : onSelectStep(step))}
                            className="flex w-full items-start gap-2 rounded px-1.5 py-1 text-left text-[10px] leading-snug text-zinc-600 transition-colors hover:bg-emerald-50/70 hover:text-emerald-900"
                          >
                            <span
                              className={`mt-0.5 flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border text-[8px] font-bold ${
                                taskDone
                                  ? "border-emerald-600 bg-emerald-600 text-white"
                                  : "border-zinc-300 bg-white text-zinc-500"
                              }`}
                            >
                              {taskDone ? <Check className="h-2 w-2" /> : taskIdx + 1}
                            </span>
                            <span className={taskDone ? "line-through text-zinc-400" : ""}>{taskText}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </li>
            );
          });

          return (
            <section key={id} className="overflow-hidden rounded-lg border border-zinc-200 bg-white">
              <button
                type="button"
                onClick={() => setExpandedPhases((previous) => ({ ...previous, [id]: !isPhaseOpen }))}
                aria-expanded={isPhaseOpen}
                className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-zinc-50"
              >
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-[10px] font-semibold text-zinc-600">
                  {phaseIndex + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[11px] font-semibold text-zinc-900">{name}</span>
                  <span className="mt-0.5 block text-[9px] text-zinc-500">
                    {percentage === null
                      ? "No missions in the saved plan"
                      : `${phaseCompleted}/${phaseSteps.length} missions · ${percentage}%`}
                  </span>
                </span>
                <ChevronDown className={`h-3.5 w-3.5 shrink-0 text-zinc-500 transition-transform ${isPhaseOpen ? "rotate-180" : ""}`} />
              </button>
              {isPhaseOpen && (
                <div className="border-t border-zinc-200 px-2 py-2">
                  {phaseRoles.length > 0 && (
                    <p className="mb-1.5 px-2.5 text-[9px] leading-relaxed text-zinc-600">
                      Responsibilities: {phaseRoles.join(" · ")}
                    </p>
                  )}
                  {phaseMissionRows.length > 0 ? (
                    <ol className="space-y-0.5">{phaseMissionRows}</ol>
                  ) : (
                    <p className="px-2.5 py-2 text-[10px] text-zinc-500">
                      {plan ? "No missions have been assigned to this phase." : "No saved mission data is available yet."}
                    </p>
                  )}
                </div>
              )}
            </section>
          );
        })}
        {unassignedSteps.length > 0 && (
          <section className="overflow-hidden rounded-lg border border-amber-200 bg-amber-50">
            <div className="px-3 py-2.5 text-[11px] font-semibold text-amber-900">Other missions</div>
            <ol className="space-y-0.5 border-t border-amber-200 px-2 py-2">
              {unassignedSteps.map(({ step, index }) => {
                const status = plan ? getMissionStatus(plan, step) : "upcoming";
                return (
                  <li key={step.id}>
                    <button
                      type="button"
                      onClick={() => onSelectStep(step)}
                      aria-current={step.id === selectedStepId ? "step" : undefined}
                      className={`w-full rounded-md px-2.5 py-2 text-left ${
                        step.id === selectedStepId ? "bg-amber-100 text-amber-950" : "text-zinc-700 hover:bg-amber-100/70"
                      }`}
                    >
                      <span className="block text-[11px]">{index + 1}. {step.title}</span>
                      <span className="mt-1 block text-[9px] text-zinc-600">
                        {status.charAt(0).toUpperCase() + status.slice(1)}{step.role ? ` · ${step.role}` : ""}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}

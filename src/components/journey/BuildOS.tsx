"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import {
  FileCode,
  FilePlus,
  Folder,
  FolderPlus,
  ArrowLeft,
  Save,
  Loader2,
  Pencil,
  Play,
  Copy,
  Trash2,
  AlertTriangle,
  Send,
  Sparkles,
  Monitor,
  Tablet,
  Smartphone,
  PanelLeftClose,
  PanelRightClose,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Terminal as TerminalIcon,
} from "lucide-react";
import { getJourneyUserId } from "@/lib/journeyUser";
import { ProblemData } from "@/lib/problemContent";
import { deriveBuildWorkspace, BuildMission } from "@/lib/buildWorkspace";
import NovaMissionWorkspace from "@/components/journey/buildos/NovaMissionWorkspace";
import {
  CodeProposal,
  type NovaMode,
  type ProposalStatus,
  NovaImplementationRoadmap,
} from "@/components/journey/buildos/BuildOSControls";
import type { ImplementationStepStatus, NovaImplementationPlan, NovaImplementationStep, NovaStepEvidenceType } from "@/lib/nova/implementationPlan";
import {
  NovaMessageContent,
} from "@/components/journey/buildos/NovaConversation";
import { getMissionStatus, PRODUCT_PHASES } from "@/components/journey/buildos/roadmap";

export function sanitizeInitializationError(raw: unknown): string {
  const message = raw instanceof Error ? raw.message : typeof raw === "string" ? raw : "";
  const trimmed = message.trim();
  if (!trimmed) {
    return "Could not initialize the saved BuildOS plan.";
  }
  if (/guided debug for|next\.config\.ts/i.test(trimmed)) {
    return "BuildOS could not generate a project-specific build plan. Verify your prerequisite phases are saved and retry project initialization.";
  }
  return trimmed;
}

type FileNode =
  | { type: "file"; name: string; path: string }
  | { type: "dir"; name: string; path: string; children: FileNode[] };

function ProjectOverview({
  problemId,
  productName,
  problemData,
  journeyPhases,
  plan,
  firstMission,
  onOpenMission,
}: {
  problemId: string;
  productName: string;
  problemData?: ProblemData | null;
  journeyPhases: any;
  plan: NovaImplementationPlan;
  firstMission: NovaImplementationStep;
  onOpenMission: () => void;
}) {
  const design = journeyPhases?.design || {};
  const savedPlan = journeyPhases?.plan || {};
  const related = problemData?.relatedInformation || {};
  const targetUsers = Array.isArray(design.selectedUsers) && design.selectedUsers.length
    ? design.selectedUsers
    : related.affectedParties || [];
  const painPoints = related.existingGaps || [];
  const constraints = [
    ...(problemData?.build?.constraints || []),
    ...(typeof design.designDecisions === "string" && design.designDecisions.trim() ? [design.designDecisions] : []),
    ...(typeof savedPlan.risksText === "string" && savedPlan.risksText.trim() ? [savedPlan.risksText] : []),
  ];
  const requirements = (problemData?.build?.tasks || [])
    .flatMap((task) => (task.requirements || []).map((item) => `${task.title}: ${item}`))
    .slice(0, 6);
  const phaseSummary = PRODUCT_PHASES.map((phase) => ({
    ...phase,
    count: plan.steps.filter((step) =>
      step.phase?.replace(/&/g, "and").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() ===
      phase.name.replace(/&/g, "and").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()
    ).length,
  }));
  const displayValues = (values: unknown) =>
    Array.isArray(values) && values.length
      ? values.filter((value): value is string => typeof value === "string" && Boolean(value.trim()))
      : [];
  const renderList = (values: unknown, emptyLabel: string) => {
    const items = displayValues(values);
    return items.length
      ? <ul className="mt-2 list-disc space-y-1 pl-5 text-[12px] leading-5 text-zinc-700">{items.map((item, index) => <li key={`${item}-${index}`}>{item}</li>)}</ul>
      : <p className="mt-2 text-[12px] text-zinc-500">{emptyLabel}</p>;
  };

  return (
    <section className="min-h-full overflow-y-auto bg-white px-6 py-8 sm:px-10">
      <div className="mx-auto max-w-4xl">
        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-700">BuildOS · Project overview</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">{productName}</h1>
        <p className="mt-2 max-w-3xl text-[13px] leading-6 text-zinc-600">
          This workspace is initialized from the saved plan for {problemId}. Review the project brief and start with the first eligible mission.
        </p>

        <div className="mt-7 grid gap-x-10 gap-y-6 border-y border-zinc-200 py-6 sm:grid-cols-2">
          <section>
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Problem statement</h2>
            <p className="mt-2 text-[13px] leading-6 text-zinc-800">{problemData?.problemStatement?.trim() || "Not recorded in the saved project brief."}</p>
            {related.context && <p className="mt-2 text-[12px] leading-5 text-zinc-600">{related.context}</p>}
          </section>
          <section>
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Target users</h2>
            {renderList(targetUsers, "Not recorded in the saved project brief.")}
          </section>
          <section>
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Recorded pain points</h2>
            {renderList(painPoints, "No separate pain-point list is recorded.")}
          </section>
          <section>
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Proposed product direction</h2>
            <p className="mt-2 text-[13px] leading-6 text-zinc-800">
              {design.productGoal || problemData?.build?.objective || related.opportunity || "Not recorded in the saved project brief."}
            </p>
          </section>
          <section>
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Product requirements</h2>
            {renderList(requirements, "No authored product requirements are recorded.")}
          </section>
          <section>
            <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Decisions and constraints</h2>
            {renderList(constraints, "No additional decisions or constraints are recorded.")}
          </section>
        </div>

        <section className="mt-7">
          <h2 className="text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Seven-phase responsibility roadmap</h2>
          <ol className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {phaseSummary.map((phase, index) => (
              <li key={phase.id} className="flex items-start gap-2 border-b border-zinc-100 py-2 text-[12px]">
                <span className="font-mono text-emerald-700">{String(index + 1).padStart(2, "0")}</span>
                <span className="flex-1 text-zinc-700">{phase.name}</span>
                <span className="text-zinc-500">{phase.count} {phase.count === 1 ? "mission" : "missions"}</span>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-7 rounded-lg border border-emerald-200 bg-emerald-50/60 p-4">
          <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-800">First mission · {firstMission.title}</p>
          <p className="mt-2 text-[12px] leading-5 text-zinc-700">{firstMission.technicalObjective || firstMission.explanation}</p>
          <p className="mt-2 text-[11px] leading-5 text-zinc-600">
            Use the BuildOS editor or your preferred IDE to do the work, then submit the mission evidence here. Nova reviews submissions; submitting evidence does not itself approve or complete a mission.
          </p>
          <button type="button" onClick={onOpenMission} className="mt-3 rounded-md bg-emerald-700 px-3.5 py-2 text-[11px] font-semibold text-white hover:bg-emerald-800">
            Open first mission
          </button>
        </section>
      </div>
    </section>
  );
}

function selectFirstIncompleteUnlockedStep(plan: NovaImplementationPlan): NovaImplementationPlan {
  const firstEligibleStep = plan.steps.find((step) =>
    step.status !== "completed" &&
    step.status !== "blocked" &&
    step.dependsOn.every((dependencyId) =>
      plan.steps.some((dependency) => dependency.id === dependencyId && dependency.status === "completed")
    )
  );
  const fallbackStep = plan.steps.find((step) => step.status !== "completed") || plan.steps[0];
  return {
    ...plan,
    currentStepId: (firstEligibleStep || fallbackStep)?.id || plan.currentStepId,
  };
}

/**
 * Fetch authoritative Part 4 progress for the project. The active mission and
 * completion/unlock state come from the backend engine, never from optimistic
 * frontend assumptions.
 */
async function fetchAuthoritativeProgress(
  problemId: string
): Promise<{ activeMissionId: string | null; error?: string }> {
  try {
    const res = await fetch(`/api/nova/progress?problemId=${encodeURIComponent(problemId)}`, {
      cache: "no-store",
    });
    const data = await res.json();
    if (!res.ok || !data?.ok) {
      return { activeMissionId: null, error: data?.error || "Could not load progress." };
    }
    return { activeMissionId: data.progress?.activeMissionId ?? null };
  } catch {
    return { activeMissionId: null, error: "Could not load progress." };
  }
}

function addSelectedMissionContext(message: string, step?: NovaImplementationStep): string {
  if (!step) return message;
  const context = [
    `Selected BuildOS mission: ${step.title} (${step.id})`,
    `Phase: ${step.phase || "Not assigned"}`,
    `Professional role: ${step.role || "Not assigned"}`,
    `Status: ${step.status}`,
    `Why it matters: ${step.explanation || "Not specified"}`,
    `Objective: ${step.technicalObjective || "Not specified"}`,
    `Execution guide: ${step.proposedChanges.join("; ") || "Not specified"}`,
    `Relevant files: ${step.relevantFiles.join(", ") || "Not specified"}`,
    `Acceptance criteria: ${step.acceptanceCriteria.join("; ") || "Not specified"}`,
    `Deliverables: ${step.deliverables?.join("; ") || "Not specified"}`,
    `Validation method: ${step.validationMethod || "Not specified"}`,
  ].join("\n");
  return `<BUILDOS_SELECTED_MISSION>\n${context}\n</BUILDOS_SELECTED_MISSION>\n\n${message}`;
}

function stripSelectedMissionContext(message: string): string {
  return message.replace(/^<BUILDOS_SELECTED_MISSION>\r?\n[\s\S]*?\r?\n<\/BUILDOS_SELECTED_MISSION>\s*/i, "");
}

function inferNovaMode(message: string): NovaMode {
  if (/\b(debug|error|exception|bug|crash|not working|fix this)\b/i.test(message)) return "DEBUG";
  if (/\b(review|verify|validate|check my|test my|audit)\b/i.test(message)) return "VERIFY";
  if (/\b(plan|roadmap|break (?:this|it) down|implementation steps)\b/i.test(message)) return "PLAN";
  if (/\b(build|implement|create|write|add|change|modify|update|code|generate)\b/i.test(message)) return "BUILD";
  return "UNDERSTAND";
}

const subscribeToDesktopViewport = (onChange: () => void) => {
  const query = window.matchMedia("(min-width: 1024px)");
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

const getDesktopViewportSnapshot = () => window.matchMedia("(min-width: 1024px)").matches;
const subscribeToViewportWidth = (onChange: () => void) => {
  window.addEventListener("resize", onChange);
  return () => window.removeEventListener("resize", onChange);
};
const getViewportWidth = () => window.innerWidth;

export type RuntimeState = "IDLE" | "SAVING" | "STARTING" | "RUNNING" | "FAILED" | "STOPPED";

type Props = {
  problemId: string;
  productName?: string;
  problemData?: ProblemData | null;
  onReadyChange?: (ready: boolean) => void;
  onBackToJourney?: () => void;
  onComplete?: () => void;
  onGoToJourneyStep?: (step: number, reason: string) => void;
  userId?: string;
};

const PREREQ_STEP_MAP: Record<string, number> = {
  Discover: 1,
  Research: 2,
  Design: 3,
  Plan: 4,
};

function parseMissingPrerequisiteInfo(
  payload: unknown,
  errorText: string
): { step: number; phaseName: string } | null {
  const record = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
  const missingList = Array.isArray(record?.missingPrerequisites)
    ? (record.missingPrerequisites as unknown[]).filter((x): x is string => typeof x === "string")
    : [];
  const stepFromPayload = typeof record?.redirectStep === "number" ? record.redirectStep : null;
  if (stepFromPayload && stepFromPayload >= 1 && stepFromPayload <= 4) {
    const phaseName =
      missingList[0] ||
      Object.entries(PREREQ_STEP_MAP).find(([, n]) => n === stepFromPayload)?.[0] ||
      `Step ${stepFromPayload}`;
    return { step: stepFromPayload, phaseName };
  }
  if (missingList.length > 0) {
    for (const phase of ["Discover", "Research", "Design", "Plan"]) {
      if (missingList.includes(phase)) {
        return { step: PREREQ_STEP_MAP[phase], phaseName: phase };
      }
    }
  }
  const match = /Missing saved output for prerequisite phase\(s\):\s*([^.]+)\./i.exec(errorText);
  if (match) {
    const names = match[1].split(",").map((s) => s.trim());
    for (const phase of ["Discover", "Research", "Design", "Plan"]) {
      if (names.includes(phase)) {
        return { step: PREREQ_STEP_MAP[phase], phaseName: phase };
      }
    }
  }
  if (/No saved journey data was found/i.test(errorText)) {
    return { step: 1, phaseName: "Discover" };
  }
  return null;
}

function flattenFiles(nodes: FileNode[], acc: string[] = []): string[] {
  for (const n of nodes) {
    if (n.type === "file") acc.push(n.path);
    else flattenFiles(n.children, acc);
  }
  return acc;
}

function stableProposalId(planId: string, stepId: string, filePath: string, code: string): string {
  const value = `${planId}\0${stepId}\0${filePath}\0${code}`;
  let hash = 2166136261;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return `proposal-${(hash >>> 0).toString(16)}`;
}

function FolderItem({
  node,
  active,
  onOpen,
  depth,
  collapsedPaths,
  onToggleCollapse,
}: {
  node: { type: "dir"; name: string; path: string; children: FileNode[] };
  active: string;
  onOpen: (path: string) => void;
  depth: number;
  collapsedPaths: Set<string>;
  onToggleCollapse: (path: string) => void;
}) {
  const isCollapsed = collapsedPaths.has(node.path);

  return (
    <li>
      <button
        type="button"
        onClick={() => onToggleCollapse(node.path)}
        className="flex w-full items-center gap-1.5 px-2 py-1 text-left text-[11px] text-zinc-400 font-mono hover:text-zinc-200 transition-colors cursor-pointer"
        style={{ paddingLeft: 8 + depth * 10 }}
      >
        <span className="text-[9px] text-zinc-500 w-2.5 shrink-0 select-none">
          {isCollapsed ? "▶" : "▼"}
        </span>
        <Folder className="h-3 w-3 text-green-500/80 shrink-0" />
        <span className="truncate">{node.name}</span>
      </button>
      {!isCollapsed && (
        <FileTree
          nodes={node.children}
          active={active}
          onOpen={onOpen}
          depth={depth + 1}
          collapsedPaths={collapsedPaths}
          onToggleCollapse={onToggleCollapse}
        />
      )}
    </li>
  );
}

function FileTree({
  nodes,
  active,
  onOpen,
  depth = 0,
  collapsedPaths = new Set(),
  onToggleCollapse = () => {},
}: {
  nodes: FileNode[];
  active: string;
  onOpen: (path: string) => void;
  depth?: number;
  collapsedPaths?: Set<string>;
  onToggleCollapse?: (path: string) => void;
}) {
  if (nodes.length === 0) {
    if (depth === 0) {
      return <p className="px-2 py-3 text-[11px] text-zinc-500">No workspace files found.</p>;
    }
    return (
      <div
        className="px-2 py-1 text-[10px] text-zinc-600 font-mono italic"
        style={{ paddingLeft: 8 + depth * 10 }}
      >
        (empty)
      </div>
    );
  }

  return (
    <ul className="space-y-0.5">
      {nodes.map((n) =>
        n.type === "dir" ? (
          <FolderItem
            key={n.path}
            node={n}
            active={active}
            onOpen={onOpen}
            depth={depth}
            collapsedPaths={collapsedPaths}
            onToggleCollapse={onToggleCollapse}
          />
        ) : (
          <li key={n.path}>
            <button
              type="button"
              onClick={() => onOpen(n.path)}
              className={`w-full flex items-center gap-1.5 px-2 py-1.5 text-left text-[11px] font-mono rounded ${
                active === n.path
                  ? "bg-green-900/50 text-green-200 font-semibold"
                  : "text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200"
              }`}
              style={{ paddingLeft: 8 + depth * 10 }}
            >
              <FileCode className="h-3 w-3 shrink-0" />
              <span className="truncate">{n.name}</span>
            </button>
          </li>
        )
      )}
    </ul>
  );
}

type ResizeOrientation = "vertical" | "horizontal";

function PanelResizeHandle({
  orientation,
  label,
  value,
  min,
  max,
  reverseKeyboard = false,
  onResizeStart,
  onResizeBy,
  onReset,
}: {
  orientation: ResizeOrientation;
  label: string;
  value: number;
  min: number;
  max: number;
  reverseKeyboard?: boolean;
  onResizeStart: (event: React.PointerEvent<HTMLDivElement>) => void;
  onResizeBy: (delta: number) => void;
  onReset: () => void;
}) {
  const vertical = orientation === "vertical";

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuenow={Math.round(value)}
      aria-valuemin={min}
      aria-valuemax={max}
      onPointerDown={onResizeStart}
      onDoubleClick={onReset}
      onKeyDown={(event) => {
        const key = event.key;
        if (key === "Home") {
          event.preventDefault();
          onReset();
          return;
        }

        const positiveKey = vertical ? "ArrowRight" : "ArrowUp";
        const negativeKey = vertical ? "ArrowLeft" : "ArrowDown";
        if (key !== positiveKey && key !== negativeKey) return;
        event.preventDefault();
        const direction = key === positiveKey ? 1 : -1;
        onResizeBy(direction * 24 * (reverseKeyboard ? -1 : 1));
      }}
      className={`group relative z-10 shrink-0 touch-none outline-none focus-visible:bg-emerald-500/30 ${
        vertical ? "w-1.5 cursor-col-resize" : "h-1.5 cursor-row-resize"
      }`}
      style={{ touchAction: "none" }}
    >
      <span
        aria-hidden="true"
        className={`absolute rounded-full bg-[#39433C] transition-colors group-hover:bg-emerald-500 group-focus-visible:bg-emerald-400 ${
          vertical ? "inset-y-0 left-[2px] w-[2px]" : "inset-x-0 top-[2px] h-[2px]"
        }`}
      />
    </div>
  );
}

function PreviewPane({
  previewHtml,
  runtimeState,
  runError,
  isRunInProgress,
  previewKey,
  previewRef,
  deviceMode,
  runProject,
  refreshPreview,
}: {
  previewHtml: string | null;
  runtimeState: RuntimeState;
  runError: string | null;
  isRunInProgress: boolean;
  previewKey: number;
  previewRef: React.RefObject<HTMLIFrameElement | null>;
  deviceMode: "desktop" | "tablet" | "mobile";
  runProject: () => void;
  refreshPreview: () => void;
}) {
  return (
    <div className="relative flex h-full min-h-0 min-w-0 justify-center overflow-auto bg-[#090B0A] p-2">
      <div
        className={`h-full min-h-0 shrink-0 overflow-hidden rounded bg-white shadow-lg transition-[width] duration-200 ${
          deviceMode === "mobile"
            ? "w-[375px] max-w-full"
            : deviceMode === "tablet"
            ? "w-[768px] max-w-full"
            : "w-full"
        }`}
      >
        {previewHtml && runtimeState !== "FAILED" ? (
          <iframe
            key={previewKey}
            ref={previewRef}
            srcDoc={previewHtml}
            title="BuildOS Preview Sandbox"
            className="h-full w-full border-none"
            sandbox="allow-scripts allow-modals"
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center bg-[#101310] p-6 text-center text-zinc-400">
            {runtimeState === "FAILED" ? (
              <>
                <AlertTriangle className="mb-2 h-7 w-7 text-rose-400" />
                <p className="text-xs font-semibold text-rose-200">Preview did not start</p>
                <p className="mt-1 max-w-sm text-[11px] text-zinc-400">{runError || "Review the Console for details, then try again."}</p>
                <button type="button" onClick={runProject} className="mt-3 rounded border border-zinc-700 px-3 py-1.5 text-[11px] text-zinc-200 hover:bg-zinc-800">Try again</button>
              </>
            ) : isRunInProgress ? (
              <>
                <Loader2 className="mb-2 h-6 w-6 animate-spin text-green-400" />
                <p className="text-xs font-semibold text-zinc-200">Preparing preview…</p>
                <p className="mt-1 max-w-sm text-[11px] text-zinc-500">BuildOS is validating files and loading the browser preview.</p>
              </>
            ) : (
              <>
                <Play className="mb-2 h-7 w-7 text-zinc-500" />
                <p className="text-xs font-semibold text-zinc-300">Run the project to open a preview</p>
                <p className="mt-1 max-w-sm text-[11px] text-zinc-500">
                  This is a browser-based React preview, not a full Next.js server.
                </p>
              </>
            )}
          </div>
        )}
      </div>
      <button
        type="button"
        onClick={refreshPreview}
        disabled={!previewHtml || runtimeState === "FAILED"}
        aria-label="Refresh preview"
        title="Refresh preview"
        className="absolute right-4 top-4 rounded border border-zinc-700 bg-[#101310] p-1.5 text-zinc-300 hover:bg-zinc-800 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <RefreshCw className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export default function BuildOS({ problemId, productName: propName, problemData, onReadyChange, onComplete, onGoToJourneyStep, userId: propUserId }: Props) {
  const userId = useMemo(() => propUserId || getJourneyUserId(), [propUserId]);
  const workspace = useMemo(() => deriveBuildWorkspace(problemData), [problemData]);
  const isDesktop = useSyncExternalStore(subscribeToDesktopViewport, getDesktopViewportSnapshot, () => false);
  const viewportWidth = useSyncExternalStore(subscribeToViewportWidth, getViewportWidth, () => 0);
  const productName = propName || workspace.productName;

  // Determine difficulty level: Beginner, Intermediate, or Advanced
  const difficulty = useMemo<"Beginner" | "Intermediate" | "Advanced">(() => {
    const raw = (problemData?.difficulty || (problemData as any)?.learning?.level || "Beginner").toString().toLowerCase();
    if (raw.includes("adv") || raw.includes("expert")) return "Advanced";
    if (raw.includes("inter")) return "Intermediate";
    return "Beginner";
  }, [problemData]);

  // Build mode derived from difficulty (can later be from DB student profile)
  const buildMode = useMemo<"guided" | "assisted" | "independent">(() => {
    if (difficulty === "Advanced") return "independent";
    if (difficulty === "Intermediate") return "assisted";
    return "guided";
  }, [difficulty]);

  // Entire Previous Journey Context (Phases 1 - 4)
  const [journeyPhases, setJourneyPhases] = useState<any>(null);
  const [journeyLoading, setJourneyLoading] = useState(true);
  const [journeyContextAuthoritative, setJourneyContextAuthoritative] = useState(false);

  const [phase, setPhase] = useState<"booting" | "ready" | "error">("booting");
  const [initError, setInitError] = useState<string | null>(null);
  const [logs, setLogs] = useState<string[]>(["Preparing BuildOS workspace..."]);
  const [tree, setTree] = useState<FileNode[]>([]);
  const [activePath, setActivePath] = useState("app/page.tsx");
  const [content, setContent] = useState("");
  const unsavedChangesRef = useRef<Record<string, string>>({});
  const latestEditorContent = useRef("");
  const updateEditorContent = useCallback((nextContent: string, forPath?: string) => {
    const targetPath = forPath || activePath;
    latestEditorContent.current = nextContent;
    setContent(nextContent);
    unsavedChangesRef.current[targetPath] = nextContent;
  }, [activePath]);
  const [dirty, setDirty] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(new Set());
  const toggleFolderCollapse = useCallback((folderPath: string) => {
    setCollapsedFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderPath)) next.delete(folderPath);
      else next.add(folderPath);
      return next;
    });
  }, []);

  // Runtime State Machine
  const [runtimeState, setRuntimeState] = useState<RuntimeState>("IDLE");
  const [previewHtml, setPreviewHtml] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState<number>(0);
  const [runError, setRunError] = useState<string | null>(null);

  // Active step / mission state
  const [activeMissionIndex, setActiveMissionIndex] = useState(0);

  // UI Panels & IDE State
  const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false);
  const [mobileNovaPanelOpen, setMobileNovaPanelOpen] = useState(false);
  const showExplorer = isDesktop || mobileExplorerOpen;
  const showNovaPanel = isDesktop || mobileNovaPanelOpen;
  const [explorerWidth, setExplorerWidth] = useState(280);
  const [novaPanelWidth, setNovaPanelWidth] = useState(340);
  const [bottomPanelHeight, setBottomPanelHeight] = useState(200);
  const [bottomPanelOpen, setBottomPanelOpen] = useState(false);
  const layoutKey = `buildos:layout:v2:${problemId || "default"}`;
  const [loadedLayoutKey, setLoadedLayoutKey] = useState<string | null>(null);
  const workspaceLayoutRef = useRef<HTMLDivElement>(null);
  const mainWorkspaceRef = useRef<HTMLElement>(null);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  const workspaceWidth = workspaceLayoutRef.current?.clientWidth || viewportWidth;
  const maxExplorerWidth = Math.max(
    260,
    Math.min(290, workspaceWidth - 400 - (showNovaPanel ? 320 : 0) - 12)
  );
  const displayedExplorerWidth = Math.min(explorerWidth, maxExplorerWidth);
  const maxNovaPanelWidth = Math.max(
    320,
    Math.min(360, workspaceWidth - 400 - (showExplorer ? displayedExplorerWidth : 0) - 12)
  );
  const displayedNovaPanelWidth = Math.min(novaPanelWidth, maxNovaPanelWidth);
  const [openTabs, setOpenTabs] = useState<string[]>(["app/page.tsx"]);
  const [activeConsoleTab, setActiveConsoleTab] = useState<"problems" | "console" | "terminal" | "tests" | "build">("console");
  const [terminalLines, setTerminalLines] = useState<string[]>([
    "BuildOS browser terminal — type 'help' for supported commands.",
  ]);
  const [terminalInput, setTerminalInput] = useState("");
  const [terminalBusy, setTerminalBusy] = useState(false);
  const [workspaceMode, setWorkspaceMode] = useState<"code" | "preview" | "split">("split");
  const [splitRatio, setSplitRatio] = useState(50);
  const [deviceMode, setDeviceMode] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      try {
        const saved = window.localStorage.getItem(layoutKey);
        if (saved) {
          const layout = JSON.parse(saved) as Record<string, unknown>;
          if (typeof layout.explorerWidth === "number" && Number.isFinite(layout.explorerWidth)) {
            setExplorerWidth(Math.min(290, Math.max(260, layout.explorerWidth)));
          }
          if (typeof layout.novaPanelWidth === "number" && Number.isFinite(layout.novaPanelWidth)) {
            setNovaPanelWidth(Math.min(360, Math.max(320, layout.novaPanelWidth)));
          }
          if (typeof layout.bottomPanelHeight === "number" && Number.isFinite(layout.bottomPanelHeight)) {
            setBottomPanelHeight(Math.min(520, Math.max(150, layout.bottomPanelHeight)));
          }
          if (typeof layout.bottomPanelOpen === "boolean") setBottomPanelOpen(layout.bottomPanelOpen);
        }
      } catch (error) {
        console.warn("[BuildOS] Could not restore workspace panel preferences.", {
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
      setLoadedLayoutKey(layoutKey);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [layoutKey]);

  useEffect(() => {
    if (loadedLayoutKey !== layoutKey) return;
    const timer = window.setTimeout(() => {
      try {
        window.localStorage.setItem(
          layoutKey,
          JSON.stringify({
            explorerWidth,
            novaPanelWidth,
            bottomPanelHeight,
            bottomPanelOpen,
          })
        );
      } catch (error) {
        console.warn("[BuildOS] Could not save workspace panel preferences.", {
          errorName: error instanceof Error ? error.name : "UnknownError",
        });
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [
    bottomPanelHeight,
    bottomPanelOpen,
    explorerWidth,
    layoutKey,
    loadedLayoutKey,
    novaPanelWidth,
  ]);

  const resizePanelBy = useCallback((panel: "explorer" | "nova" | "console" | "split", delta: number) => {
    if (panel === "explorer") {
      const availableWidth = workspaceLayoutRef.current?.clientWidth ?? window.innerWidth;
      const maxWidth = Math.max(
        260,
        Math.min(290, availableWidth - 400 - (showNovaPanel ? 320 : 0) - 12)
      );
      setExplorerWidth(Math.min(maxWidth, Math.max(260, displayedExplorerWidth + delta)));
      return;
    }

    if (panel === "nova") {
      const availableWidth = workspaceLayoutRef.current?.clientWidth ?? window.innerWidth;
      const maxWidth = Math.max(
        320,
        Math.min(360, availableWidth - 400 - (showExplorer ? displayedExplorerWidth : 0) - 12)
      );
      setNovaPanelWidth(Math.min(maxWidth, Math.max(320, displayedNovaPanelWidth + delta)));
      return;
    }

    if (panel === "split") {
      const availableWidth = mainWorkspaceRef.current?.clientWidth ?? window.innerWidth;
      setSplitRatio((ratio) => Math.min(70, Math.max(30, ratio + (delta / availableWidth) * 100)));
      return;
    }

    const availableHeight = mainWorkspaceRef.current?.clientHeight ?? window.innerHeight;
    const maxHeight = Math.max(150, Math.min(520, availableHeight - 180));
    setBottomPanelHeight((height) => Math.min(maxHeight, Math.max(150, height + delta)));
  }, [displayedExplorerWidth, displayedNovaPanelWidth, showExplorer, showNovaPanel]);

  const beginPanelResize = useCallback((
    panel: "explorer" | "nova" | "console" | "split",
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    event.preventDefault();
    resizeCleanupRef.current?.();

    const startX = event.clientX;
    const startY = event.clientY;
    const startExplorerWidth = displayedExplorerWidth;
    const startNovaWidth = displayedNovaPanelWidth;
    const startBottomHeight = bottomPanelHeight;
    const startSplitRatio = splitRatio;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = panel === "console" ? "row-resize" : "col-resize";
    document.body.style.userSelect = "none";

    const move = (moveEvent: PointerEvent) => {
      if (panel === "explorer") {
        const availableWidth = workspaceLayoutRef.current?.clientWidth ?? window.innerWidth;
        const maxWidth = Math.max(
          260,
          Math.min(480, availableWidth - 320 - (showNovaPanel ? 280 : 0) - 12)
        );
        setExplorerWidth(Math.min(maxWidth, Math.max(260, startExplorerWidth + moveEvent.clientX - startX)));
      } else if (panel === "nova") {
        const availableWidth = workspaceLayoutRef.current?.clientWidth ?? window.innerWidth;
        const maxWidth = Math.max(
          280,
          Math.min(480, availableWidth - 320 - (showExplorer ? displayedExplorerWidth : 0) - 12)
        );
        setNovaPanelWidth(Math.min(maxWidth, Math.max(280, startNovaWidth + startX - moveEvent.clientX)));
      } else if (panel === "split") {
        const availableWidth = mainWorkspaceRef.current?.clientWidth ?? window.innerWidth;
        const nextRatio = startSplitRatio + ((moveEvent.clientX - startX) / availableWidth) * 100;
        setSplitRatio(Math.min(70, Math.max(30, nextRatio)));
      } else {
        const availableHeight = mainWorkspaceRef.current?.clientHeight ?? window.innerHeight;
        const maxHeight = Math.max(150, Math.min(520, availableHeight - 180));
        setBottomPanelHeight(Math.min(maxHeight, Math.max(150, startBottomHeight + startY - moveEvent.clientY)));
      }
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", cleanup);
      window.removeEventListener("pointercancel", cleanup);
      window.removeEventListener("blur", cleanup);
      document.body.style.cursor = previousCursor;
      document.body.style.userSelect = previousUserSelect;
      if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null;
    };

    resizeCleanupRef.current = cleanup;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", cleanup);
    window.addEventListener("pointercancel", cleanup);
    window.addEventListener("blur", cleanup);
  }, [
    bottomPanelHeight,
    displayedExplorerWidth,
    displayedNovaPanelWidth,
    splitRatio,
    showExplorer,
    showNovaPanel,
  ]);

  useEffect(() => () => resizeCleanupRef.current?.(), []);

  // Nova AI Chat & Code Proposals State
  const [proposalStatuses, setProposalStatuses] = useState<Record<string, ProposalStatus>>({});
  const [proposalBases, setProposalBases] = useState<Record<string, string | null>>({});
  const [proposalBaseErrors, setProposalBaseErrors] = useState<Record<string, string>>({});
  const [proposalPlanSteps, setProposalPlanSteps] = useState<Record<string, string>>({});
  const [applyingProposal, setApplyingProposal] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [novaMessages, setNovaMessages] = useState<Array<{
    role: "user" | "assistant";
    content: string;
    clientMessageId?: string;
    deliveryStatus?: "ok" | "failed";
    linkedClientMessageId?: string;
    superseded?: boolean;
  }>>([]);
  const [novaConversationId, setNovaConversationId] = useState<string | null>(null);
  const [novaConversationReadyFor, setNovaConversationReadyFor] = useState<string | null>(null);
  const [implementationPlan, setImplementationPlan] = useState<NovaImplementationPlan | null>(null);
  const [activePlanStepId, setActivePlanStepId] = useState<string | null>(null);
  const [planInitializationState, setPlanInitializationState] = useState<"loading" | "ready" | "error">("loading");
  const [planInitializationError, setPlanInitializationError] = useState<string | null>(null);
  const [missingPrerequisiteTarget, setMissingPrerequisiteTarget] = useState<{ step: number; phaseName: string } | null>(null);
  const [welcomeError, setWelcomeError] = useState<string | null>(null);
  const [planInitializationAttempt, setPlanInitializationAttempt] = useState(0);
  const retryingInitRef = useRef(false);
  const onGoToJourneyStepRef = useRef(onGoToJourneyStep);
  onGoToJourneyStepRef.current = onGoToJourneyStep;
  const [explorerTab, setExplorerTab] = useState<"files" | "roadmap">("roadmap");
  const [centerView, setCenterView] = useState<"overview" | "mission" | "file">("overview");
  const [submittingStepId, setSubmittingStepId] = useState<string | null>(null);
  const [reviewingStepId, setReviewingStepId] = useState<string | null>(null);
  const [submissionError, setSubmissionError] = useState<string | null>(null);
  const novaConversationReady = novaConversationReadyFor === problemId;
  const [novaInput, setNovaInput] = useState("");
  const [novaLoading, setNovaLoading] = useState(false);

  useEffect(() => {
    let active = true;

    async function loadConversation() {
      try {
        setPlanInitializationState("loading");
        setPlanInitializationError(null);
        setMissingPrerequisiteTarget(null);
        setWelcomeError(null);
        // Surface a backend-declared preparation failure cleanly instead of
        // routing through Nova's file-level Guided Debug fallback.
        let prepFailedMessage: string | null = null;
        let prepMissingTarget: { step: number; phaseName: string } | null = null;
        try {
          const prepResponse = await fetch(`/api/nova/preparation?problemId=${encodeURIComponent(problemId)}`, { cache: "no-store" });
          const prepData = await prepResponse.json().catch(() => null);
          if ((prepData as any)?.state === "failed") {
            prepFailedMessage = sanitizeInitializationError(
              (prepData as any)?.error ||
                "Nova could not generate your build roadmap right now. Click Retry project initialization to try again."
            );
            prepMissingTarget = parseMissingPrerequisiteInfo(prepData, prepFailedMessage);
          }
        } catch {
          // Transient prep-state check failure is non-fatal; continue normally.
        }
        if (prepFailedMessage) {
          if (prepMissingTarget) {
            setMissingPrerequisiteTarget(prepMissingTarget);
            if (onGoToJourneyStepRef.current) {
              onGoToJourneyStepRef.current(prepMissingTarget.step, prepFailedMessage);
              return;
            }
          }
          throw new Error(prepFailedMessage);
        }
        let response = await fetch(`/api/nova/chat?problemId=${encodeURIComponent(problemId)}`, { cache: "no-store" });
        let data = await response.json().catch(() => null);
        if (!response.ok || !data?.ok || typeof data.conversationId !== "string" || !Array.isArray(data.messages)) {
          throw new Error(sanitizeInitializationError(data?.error || "Could not load the saved project conversation."));
        }
        let loadedPlan =
          data.implementationPlan && typeof data.implementationPlan === "object"
            ? data.implementationPlan as NovaImplementationPlan
            : null;
        if (!loadedPlan) {
          const prepPostRes = await fetch("/api/nova/preparation", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              problemId,
              productName,
              problemStatement: problemData?.problemStatement,
            }),
          });
          const prepPostData = await prepPostRes.json().catch(() => null);
          if (!prepPostRes.ok || !(prepPostData as any)?.ok) {
            const errMsg = sanitizeInitializationError(
              (prepPostData as any)?.error ||
                "Could not prepare the project build roadmap. Click Retry project initialization to try again."
            );
            const missingTarget = parseMissingPrerequisiteInfo(prepPostData, errMsg);
            if (missingTarget) {
              setMissingPrerequisiteTarget(missingTarget);
              if (onGoToJourneyStepRef.current) {
                onGoToJourneyStepRef.current(missingTarget.step, errMsg);
                return;
              }
            }
            throw new Error(errMsg);
          }
          if (!active) return;
          response = await fetch(`/api/nova/chat?problemId=${encodeURIComponent(problemId)}`, { cache: "no-store" });
          data = await response.json().catch(() => null);
          if (!response.ok || !data?.ok || typeof data.conversationId !== "string" || !Array.isArray(data.messages)) {
            throw new Error(sanitizeInitializationError(data?.error || "Could not load Nova's saved BuildOS plan."));
          }
          loadedPlan = data.implementationPlan && typeof data.implementationPlan === "object"
            ? data.implementationPlan as NovaImplementationPlan
            : null;
        }
        if (!active) return;
        if (!loadedPlan) throw new Error("Nova did not save a usable implementation plan for this project.");

        const selectedPlan = selectFirstIncompleteUnlockedStep(loadedPlan);
        setNovaConversationId(data.conversationId);
        setImplementationPlan(selectedPlan);
        // Restore the active mission from authoritative backend progress, falling
        // back to the plan's current step if the progress endpoint is unavailable.
        const progress = await fetchAuthoritativeProgress(problemId);
        if (!active) return;
        setActivePlanStepId(progress.activeMissionId ?? selectedPlan.currentStepId);
        const restoredMessages = data.messages
          .filter((message: unknown) =>
            Boolean(
              message &&
              typeof message === "object" &&
              ["user", "assistant"].includes((message as { role?: string }).role || "") &&
              typeof (message as { content?: unknown }).content === "string"
            )
          )
          .map((message: {
            role: "user" | "assistant";
            content: string;
            deliveryStatus?: "ok" | "failed";
            clientMessageId?: string;
            linkedClientMessageId?: string;
            superseded?: boolean;
          }) => ({
            role: message.role,
            content: stripSelectedMissionContext(message.content),
            deliveryStatus: message.deliveryStatus,
            clientMessageId: message.clientMessageId,
            linkedClientMessageId: message.linkedClientMessageId,
            superseded: message.superseded,
          }))
          .filter((message: { role?: string; content?: string; superseded?: boolean }) =>
            !message.superseded &&
            !(message.role === "assistant" && /^###\s*📚?\s*Guided Debug for `next\.config\.ts`/i.test(message.content || ""))
          );
        const storedWelcome = typeof data.buildOSWelcome === "string" ? data.buildOSWelcome : null;
        if (storedWelcome && !restoredMessages.some((message: { role: string; content: string }) =>
          message.role === "assistant" && /^Welcome to BuildOS\b/i.test(message.content.trim())
        )) {
          restoredMessages.unshift({ role: "assistant", content: storedWelcome });
        }
        setNovaMessages(restoredMessages);

        if (!data.buildOSWelcome) {
          try {
            const welcomeResponse = await fetch("/api/nova/chat", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                message: "Create my one-time BuildOS welcome from the authenticated project context.",
                conversationId: data.conversationId,
                context: {
                  problemId,
                  mentorMode: "WELCOME",
                  initialWelcome: true,
                  activePlanStepId: selectedPlan.currentStepId,
                },
              }),
            });
            const welcomeData = await welcomeResponse.json().catch(() => null);
            if (!welcomeResponse.ok || !welcomeData?.ok || typeof welcomeData.message !== "string") {
              throw new Error(welcomeData?.message || welcomeData?.error || "Nova could not create the project welcome.");
            }
            if (active) {
              setNovaMessages((messages) => messages.some((message) =>
                message.role === "assistant" && /^Welcome to BuildOS\b/i.test(message.content.trim())
              ) ? messages : [...messages, { role: "assistant", content: welcomeData.message }]);
            }
          } catch (error) {
            if (active) {
              setWelcomeError(error instanceof Error ? error.message : "Nova could not create the project welcome.");
            }
          }
        }
        if (active) setPlanInitializationState("ready");
      } catch (error) {
        if (!active) return;
        console.error("[BuildOS] Could not initialize the project-specific BuildOS plan.", error);
        setPlanInitializationError(sanitizeInitializationError(error));
        setPlanInitializationState("error");
      } finally {
        if (active) setNovaConversationReadyFor(problemId);
      }
    }

    void loadConversation();
    return () => {
      active = false;
    };
  }, [problemId, planInitializationAttempt]);

  // Fetch full journey data (Phases 1-4) on mount
  useEffect(() => {
    let isMounted = true;
    async function loadJourneyContext() {
      const pid = problemId || problemData?.problemId || (problemData as any)?.id;
      if (!pid) {
        if (isMounted) {
          setJourneyPhases(null);
          setJourneyContextAuthoritative(false);
          setJourneyLoading(false);
        }
        return;
      }

      // 1. Try localStorage cache for instant availability
      try {
        const rawLocal = localStorage.getItem(`make_mistakes_phases_${pid}`) || localStorage.getItem(`journey_phases_${pid}`);
        if (rawLocal) {
          const parsed = JSON.parse(rawLocal);
          if (isMounted && parsed) setJourneyPhases(parsed);
        }
      } catch {
        // ignore storage parse errors
      }

      // 2. Fetch authoritative state from DB
      try {
        const effectiveUid = propUserId || userId || getJourneyUserId();
        const res = await fetch(`/api/journey/user-data?userId=${encodeURIComponent(effectiveUid)}&problemId=${encodeURIComponent(pid)}`);
        if (res.ok) {
          const data = await res.json();
          if (isMounted && data?.phases && typeof data.phases === "object") {
            setJourneyPhases(data.phases);
            setJourneyContextAuthoritative(true);
          } else if (isMounted) {
            setJourneyPhases(null);
            setJourneyContextAuthoritative(false);
          }
        } else if (isMounted) {
          setJourneyPhases(null);
          setJourneyContextAuthoritative(false);
        }
      } catch (err) {
        console.error("Failed to load journey context in BuildOS:", err);
        if (isMounted) {
          setJourneyPhases(null);
          setJourneyContextAuthoritative(false);
        }
      } finally {
        if (isMounted) setJourneyLoading(false);
      }
    }

    loadJourneyContext();
    return () => {
      isMounted = false;
    };
  }, [problemId, problemData?.problemId, propUserId, userId]);

  const parseNovaProposals = useCallback((text: string, messageIndex = 0) => {
    if (!text) return [];
    const proposals: Array<{ id: string; filePath: string; code: string }> = [];
    const regex = /```(?:tsx|jsx|typescript|javascript|ts|js)?[\r\n]+([\s\S]*?)```/g;
    let match;
    while ((match = regex.exec(text)) !== null) {
      const rawCode = match[1] || "";
      const fileHeaderMatch = rawCode.match(/(?:\/\/|\/\*)\s*FILE:\s*([^\r\n]+)/i);
      let filePath = "";
      if (fileHeaderMatch) {
        filePath = fileHeaderMatch[1].trim();
      } else {
        const lineMatch = rawCode.match(/^[\/\#\*]*\s*([a-zA-Z0-9_\-\/]+\.(?:tsx|ts|jsx|js|css|json))/m);
        if (lineMatch) filePath = lineMatch[1].trim();
      }

      if (filePath && rawCode.trim().length > 10) {
        proposals.push({
          id: stableProposalId(
            novaConversationId || "unplanned",
            String(messageIndex),
            filePath,
            rawCode
          ),
          filePath,
          code: rawCode
            .replace(/^\s*(?:\/\/|\/\*)\s*FILE:\s*[^\r\n]+\r?\n/i, "")
            .trim(),
        });
      }
    }
    return implementationPlan ? proposals.slice(0, 1) : proposals;
  }, [implementationPlan, novaConversationId]);

  useEffect(() => {
    const step = implementationPlan?.steps.find(
      (candidate) => candidate.id === implementationPlan.currentStepId
    );
    if (!step?.proposalId) return;
    for (const [messageIndex, message] of novaMessages.entries()) {
      if (message.role !== "assistant") continue;
      const proposal = parseNovaProposals(message.content, messageIndex)
        .find((candidate) => candidate.id === step.proposalId);
      if (proposal) {
        setProposalPlanSteps((previous) =>
          previous[proposal.id] === step.id
            ? previous
            : { ...previous, [proposal.id]: step.id }
        );
        setProposalStatuses((previous) =>
          previous[proposal.id]
            ? previous
            : {
                ...previous,
                [proposal.id]: ["executing", "completed", "validation_failed"].includes(step.status)
                  ? "applied"
                  : "pending",
              }
        );
        break;
      }
    }
  }, [implementationPlan, novaMessages, parseNovaProposals]);

  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previewRef = useRef<HTMLIFrameElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const shouldAutoScrollChatRef = useRef(true);

  useEffect(() => {
    if (!shouldAutoScrollChatRef.current) return;
    const frame = window.requestAnimationFrame(() => {
      const container = chatScrollRef.current;
      if (container) container.scrollTo({ top: container.scrollHeight, behavior: "smooth" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [novaMessages, novaLoading]);

  const activeMission: BuildMission = workspace.missions[activeMissionIndex] || workspace.missions[0];

  const resolvedPlanStep =
    implementationPlan?.steps.find((step) => step.id === activePlanStepId) ||
    implementationPlan?.steps.find((step) => step.id === implementationPlan.currentStepId);
  const currentImplementationStep =
    resolvedPlanStep ||
    (implementationPlan && implementationPlan.steps.length > 0 ? implementationPlan.steps[0] : undefined);
  const showMissionWorkspace = Boolean(implementationPlan) && Boolean(currentImplementationStep);
  const selectPlanStep = useCallback((step: NovaImplementationStep) => {
    // Retrieve server-authoritative mission access before activating the
    // mission, so a locked mission never renders as an active, executable
    // mission. Only accessible missions are activated and started/resumed.
    void fetch(
      `/api/nova/mission?problemId=${encodeURIComponent(problemId)}&stepId=${encodeURIComponent(step.id)}`,
      { cache: "no-store" }
    )
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!data?.ok) {
          setSubmissionError(data?.error || "Could not load mission access.");
          return;
        }
        // Activate only when the server explicitly confirms access. A missing
        // or non-accessible access decision must never present the mission as
        // an executable, active mission.
        if (!data.access?.accessible) {
          setSubmissionError(data.access?.reason || "This mission is locked. Complete its prerequisites first.");
          return;
        }
        setActivePlanStepId(step.id);
        setCenterView("mission");
        setSubmissionError(null);
        // Start/resume the selected mission through Part 2's endpoint, which
        // enforces dependency locks server-side. Non-fatal on failure so
        // selection still works; a lock surfaces as an explicit message.
        void fetch("/api/nova/mission", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ problemId, stepId: step.id }),
        })
          .then(async (postRes) => {
            const postData = await postRes.json().catch(() => ({}));
            if (!postRes.ok || !postData?.ok) {
              setSubmissionError(postData?.error || "This mission is locked. Complete its prerequisites first.");
            }
          })
          .catch(() => {
            /* non-fatal */
          });
        if (!isDesktop) {
          setMobileExplorerOpen(false);
        }
      })
      .catch(() => {
        /* non-fatal */
      });
  }, [isDesktop, problemId]);
  const activeNovaConversationId = novaConversationReady ? novaConversationId : null;
  const displayedNovaMessages = novaConversationReady && planInitializationState === "ready"
    ? novaMessages
    : [{
        role: "assistant" as const,
        content: planInitializationState === "error"
          ? planInitializationError || "BuildOS could not load the saved project plan."
          : "Loading your saved project context and implementation plan…",
      }];
  const pushLog = useCallback((line: string) => {
    setLogs((prev) => [...prev.slice(-80), line]);
  }, []);

  const saveFile = useCallback(async () => {
    setSaveError(null);
    try {
      const res = await fetch("/api/buildos/files", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, problemId, path: activePath, content }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Save failed");
      if (latestEditorContent.current === content) {
        setDirty(false);
        delete unsavedChangesRef.current[activePath];
      }
      pushLog(`Saved ${activePath}`);
      return true;
    } catch (err: any) {
      const message = err.message || "Save failed";
      setSaveError(message);
      pushLog(`Save failed: ${message}`);
      return false;
    }
  }, [userId, problemId, activePath, content, pushLog]);

  const persistImplementationStatus = async (
    stepId: string,
    status: ImplementationStepStatus,
    proposal?: { id: string; content?: string }
  ) => {
    if (!activeNovaConversationId) throw new Error("Nova conversation is not ready.");
    const response = await fetch("/api/nova/implementation", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        problemId,
        conversationId: activeNovaConversationId,
        stepId,
        status,
        proposalId: proposal?.id,
        proposalContent: proposal?.content,
      }),
    });
    const data = await response.json();
    if (!response.ok || !data.ok) {
      throw new Error(data.error || "Could not save implementation progress.");
    }
    setImplementationPlan(selectFirstIncompleteUnlockedStep(data.implementationPlan));
  };

  const applyNovaProposal = async (proposal: { id: string; filePath: string; code: string }) => {
    const proposedAgainst = proposalBases[proposal.id];
    if (proposedAgainst === undefined || proposalBaseErrors[proposal.id]) return;
    if (activePath === proposal.filePath && content !== proposedAgainst) {
      alert("This file changed after Nova prepared the proposal. Ask Nova for a revision before applying it.");
      return;
    }
    if (dirty && !(await saveFile())) return;

    setApplyingProposal(proposal.id);
    try {
      const stepId = proposalPlanSteps[proposal.id];
      if (stepId) {
        await persistImplementationStatus(stepId, "approved", { id: proposal.id });
        await persistImplementationStatus(stepId, "executing", { id: proposal.id });
      }
      const res = await fetch("/api/buildos/files", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          problemId,
          path: proposal.filePath,
          content: proposal.code,
          source: "nova_approved",
          ...(stepId ? {
            implementation: {
              conversationId: activeNovaConversationId,
              stepId,
              proposalId: proposal.id,
            },
          } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        alert(`Failed to apply proposal: ${data.error || "Unknown error"}`);
        return;
      }

      if (!openTabs.includes(proposal.filePath)) {
        setOpenTabs((prev) => [...prev, proposal.filePath]);
      }
      setActivePath(proposal.filePath);
      updateEditorContent(proposal.code);
      setDirty(false);

      setProposalStatuses((prev) => ({ ...prev, [proposal.id]: "applied" }));
      setSaveError(null);

      const treeRes = await fetch(
        `/api/buildos/files?userId=${encodeURIComponent(userId)}&problemId=${encodeURIComponent(problemId)}`
      );
      if (treeRes.ok) {
        const treeData = await treeRes.json();
        if (treeData.tree) setTree(treeData.tree);
      }

      setLogs((prev) => [...prev, `[${new Date().toLocaleTimeString()}] ✓ Applied Nova code proposal to ${proposal.filePath}`]);
    } catch (err) {
      alert(`Failed to apply proposal: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setApplyingProposal(null);
    }
  };

  const activeRunIdRef = useRef<number>(0);
  const activeRunTaskIdRef = useRef<number>(activeMission.id);

  // Controlled, deterministic Run handler (MUST NOT BE CALLED AUTOMATICALLY)
  const runProject = useCallback(async () => {
    // Prevent duplicate concurrent runs
    if (runtimeState === "SAVING" || runtimeState === "STARTING") {
      return;
    }

    const currentRunId = Date.now();
    activeRunIdRef.current = currentRunId;
    activeRunTaskIdRef.current = activeMission.id;

    setRuntimeState("SAVING");
    setRunError(null);
    setBottomPanelOpen(true);
    setLogs((prev) => [...prev.filter((l) => !l.startsWith("✓") && !l.startsWith("Error:") && !l.startsWith("Build failed")), `--- Run Execution ---`, "Saving workspace files..."]);

    // Save the active file before running; do not report a run after a failed save.
    const currentWorkspaceFiles: Record<string, string> = {};
    if (activePath && content !== undefined) {
      if (dirty && !(await saveFile())) {
        setRuntimeState("FAILED");
        setRunError("Could not save the active file. Resolve the save error before running.");
        return;
      }
      currentWorkspaceFiles[activePath] = content;
    }

    setRuntimeState("STARTING");

    // 2. Execute build & compile preview payload using user's current workspace
    try {
      const res = await fetch("/api/buildos/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          problemId,
          taskId: activeMission.id,
          runId: currentRunId,
          files: currentWorkspaceFiles,
        }),
      });
      const data = await res.json();

      if (activeRunIdRef.current !== currentRunId) return; // Stale run check

      if (!data.ok) {
        setRuntimeState("FAILED");
        setActiveConsoleTab("problems");
        setRunError(data.error || "Build failed");
        pushLog(data.error || "Build failed");
        return;
      }

      setPreviewHtml(data.previewHtml);
      setPreviewKey(Date.now());
      setRuntimeState("STARTING");
      (data.logs || []).forEach((l: string) => pushLog(l));
    } catch (err: any) {
      if (activeRunIdRef.current !== currentRunId) return;
      setRuntimeState("FAILED");
      setActiveConsoleTab("problems");
      setRunError(err.message || String(err));
      pushLog(err.message || String(err));
    }
  }, [userId, problemId, activePath, activeMission.id, content, dirty, runtimeState, pushLog, saveFile]);

  // Browser-based interactive terminal: routes supported commands to the real
  // BuildOS services/workspace data. Not an OS shell (their hosted sandbox).
  const runTerminalCommand = useCallback(async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const argv = trimmed.split(/\s+/);
    const cmd = argv[0].toLowerCase();
    const rest = argv.slice(1);
    const write = (line: string) => setTerminalLines((prev) => [...prev, line]);

    write(`$ ${trimmed}`);

    switch (cmd) {
      case "help":
        write("Supported commands:");
        write("  help                  show this help");
        write("  clear                 clear terminal output");
        write("  tree                  list all workspace files");
        write("  ls [path]             list workspace entries under a path");
        write("  cat <file>            print the file currently open in the editor");
        write("  build|validate|test   alias for the SAME server-side validation + preview build");
        write("                        (they run the identical pipeline; there is no separate");
        write("                         'build' vs 'test' vs 'validate' capability)");
        break;
      case "clear":
        setTerminalLines([]);
        break;
      case "tree": {
        const files = flattenFiles(tree);
        write(files.length ? files.join("\n") : "(workspace is empty)");
        break;
      }
      case "ls": {
        const files = flattenFiles(tree);
        const prefix = rest[0] ? String(rest[0]).replace(/\/+$/, "") : "";
        const entries = files.filter((f) => (prefix ? f.startsWith(prefix + "/") : true));
        write(entries.length ? entries.join("\n") : `No entries found matching "${prefix}".`);
        break;
      }
      case "cat": {
        const target = rest[0];
        if (!target) {
          write("Usage: cat <file>");
          break;
        }
        if (target === activePath && content !== undefined) {
          write(content);
          break;
        }
        write(`Cannot read "${target}" without opening it in the editor (content is not loaded server-side).`);
        break;
      }
      case "validate":
      case "test":
      case "build": {
        if (terminalBusy) {
          write("A command is already running.");
          break;
        }
        setTerminalBusy(true);
        write("Saving workspace files and running server-side validation...");
        try {
          const payloadFiles: Record<string, string> = {};
          if (activePath && content !== undefined) payloadFiles[activePath] = content;
          const res = await fetch("/api/buildos/run", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              userId,
              problemId,
              taskId: activeMission.id,
              runId: Date.now(),
              files: payloadFiles,
            }),
          });
          const data = await res.json().catch(() => ({}));
          const out = Array.isArray(data.logs) ? data.logs : [];
          if (out.length) write(out.join("\n"));
          if (!data.ok) {
            write(data.error || "Build failed (no detail returned).");
          } else {
            write("✓ Build/validation completed successfully.");
          }
        } catch (err: unknown) {
          write(`Error: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
          setTerminalBusy(false);
        }
        break;
      }
      default:
        write(`Unknown command: ${cmd} — type 'help' for supported commands.`);
    }
  }, [tree, activePath, content, userId, problemId, activeMission.id, terminalBusy]);

  // Handle postMessage events from preview iframe sandbox
  useEffect(() => {
    const handlePreviewMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.source !== "makemistakes-buildos-preview") return;
      if (!previewRef.current || event.source !== previewRef.current.contentWindow) return;

      // Filter out stale events from previous run executions
      if (data.runId && activeRunIdRef.current > 0 && String(data.runId) !== String(activeRunIdRef.current)) return;

      if (data.type === "ready") {
        setRuntimeState("RUNNING");
        pushLog("✓ Project running");
        pushLog("✓ Preview ready");
        void fetch("/api/nova/activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            problemId,
            taskId: activeRunTaskIdRef.current,
            type: "preview_ready",
            runId: String(data.runId || ""),
          }),
        }).then(async (response) => {
          if (!response.ok) console.warn("[BuildOS] Could not persist preview-ready history.");
        }).catch((error) => console.warn("[BuildOS] Could not persist preview-ready history.", error));
      } else if (data.type === "error") {
        setRuntimeState("FAILED");
        setActiveConsoleTab("problems");
        const name = data.name || "RuntimeError";
        const msg = data.message || "An unhandled JavaScript exception occurred in preview.";
        const fullErr = `Runtime Error (${name}): ${msg}`;
        setRunError(fullErr);
        pushLog(`Error: ${fullErr}`);
        void fetch("/api/nova/activity", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            problemId,
            taskId: activeRunTaskIdRef.current,
            type: "runtime_error",
            runId: String(data.runId || ""),
            error: fullErr,
          }),
        }).then(async (response) => {
          if (!response.ok) console.warn("[BuildOS] Could not persist preview runtime error.");
        }).catch((error) => console.warn("[BuildOS] Could not persist preview runtime error.", error));
      }
    };

    window.addEventListener("message", handlePreviewMessage);
    return () => window.removeEventListener("message", handlePreviewMessage);
  }, [problemId, pushLog, workspace.missions]);

  const ensure = useCallback(async (forceReinstall = false) => {
    setPhase("booting");
    setInitError(null);
    setLogs(["Installing development environment..."]);
    try {
      const res = await fetch("/api/buildos/workspace", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, problemId, forceReinstall }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Workspace failed (${res.status})`);

      setTree(data.tree || []);
      for (const l of data.logs || []) {
        const line = String(l).trim();
        if (line) pushLog(line);
      }

      if (!data.environmentReady) {
        const reason = data.workspace?.lastError || "Environment provisioning failed";
        setInitError(reason);
        setPhase("error");
        pushLog(reason);
        onReadyChange?.(false);
        return;
      }

      setPhase("ready");
      onReadyChange?.(true);

      let initialMissionIndex = 0;
      let restoredActiveTask = false;
      let restoredCompletedIds: number[] = [];
      try {
        const progressResponse = await fetch(
          `/api/nova/activity?problemId=${encodeURIComponent(problemId)}`
        );
        const progress = await progressResponse.json();
        if (!progressResponse.ok || !progress.ok) {
          throw new Error(progress.error || "Could not restore task progress.");
        }

        const completedIds = Array.isArray(progress.completedTaskIds)
          ? progress.completedTaskIds.filter((id: unknown): id is number =>
              Number.isInteger(id) && workspace.missions.some((mission) => mission.id === id)
            )
          : [];
        restoredCompletedIds = completedIds;

        const selectedIndex = workspace.missions.findIndex((mission) =>
          mission.id === progress.activeTaskId && !completedIds.includes(mission.id)
        );
        if (selectedIndex >= 0) {
          initialMissionIndex = selectedIndex;
          restoredActiveTask = true;
        } else {
          const nextIndex = workspace.missions.findIndex((mission) =>
            mission.id === progress.nextTaskId
          );
          if (nextIndex >= 0) {
            initialMissionIndex = nextIndex;
          } else if (completedIds.length === workspace.missions.length) {
            initialMissionIndex = workspace.missions.length - 1;
          }
        }
      } catch (error) {
        console.warn("[BuildOS] Could not restore persisted task progress.", error);
        pushLog("Could not restore saved task progress. Showing the first available task.");
      }

      setActiveMissionIndex(initialMissionIndex);
      await loadStepFiles(initialMissionIndex);
      if (
        !restoredActiveTask &&
        workspace.missions[initialMissionIndex] &&
        !restoredCompletedIds.includes(workspace.missions[initialMissionIndex].id)
      ) {
        try {
          const response = await fetch("/api/nova/activity", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              problemId,
              taskId: workspace.missions[initialMissionIndex].id,
              type: "task_started",
            }),
          });
          if (!response.ok) throw new Error("Could not persist the active BuildOS task.");
        } catch (error) {
          console.warn("[BuildOS] Could not persist the active task.", error);
          pushLog("The selected task could not be saved; Nova may report the active task as unknown.");
        }
      }

      // STRICT REQUIREMENT: DO NOT CALL runProject() AUTOMATICALLY!
    } catch (err: any) {
      const message = err?.message || String(err);
      setInitError(message);
      setPhase("error");
      pushLog(message);
      onReadyChange?.(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, problemId]);

  async function openFile(filePath: string, skipDirtyCheck = false): Promise<boolean> {
    if (!skipDirtyCheck && dirty && !(await saveFile())) {
      return false;
    }
    // If in-memory unsaved changes exist for this tab, restore them directly
    if (unsavedChangesRef.current[filePath] !== undefined) {
      setActivePath(filePath);
      updateEditorContent(unsavedChangesRef.current[filePath], filePath);
      setDirty(true);
      setOpenTabs((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));
      return true;
    }
    const res = await fetch(
      `/api/buildos/files?userId=${encodeURIComponent(userId)}&problemId=${encodeURIComponent(problemId)}&path=${encodeURIComponent(filePath)}`
    );
    const data = await res.json();
    if (!res.ok) {
      pushLog(data.error || "Could not open file");
      return false;
    }
    setActivePath(filePath);
    updateEditorContent(data.content || "", filePath);
    setDirty(false);
    setOpenTabs((prev) => (prev.includes(filePath) ? prev : [...prev, filePath]));
    return true;
  }

  const closeTab = (path: string, e: React.MouseEvent) => {
    e.stopPropagation();
    const remaining = openTabs.filter((t) => t !== path);
    setOpenTabs(remaining);
    if (activePath === path && remaining.length > 0) {
      openFile(remaining[remaining.length - 1], true);
    }
  };

  async function loadStepFiles(stepIdx: number) {
    const mission = workspace.missions[stepIdx];
    const mainFile = mission?.files && mission.files[0] ? mission.files[0] : "app/page.tsx";
    const targetMainFile =
      mainFile === "page.tsx"
        ? "app/page.tsx"
        : mainFile.startsWith("app/")
        ? mainFile
        : `app/${mainFile}`;

    await openFile(targetMainFile, true);
  }

  const createFile = async () => {
    const name = window.prompt("New file path (e.g. components/Card.tsx)");
    if (!name) return;
    let clean = name.trim().replace(/^\/+/, "");
    if (!clean.includes(".")) {
      clean = `${clean}.tsx`;
    }
    const res = await fetch("/api/buildos/files", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId,
        problemId,
        path: clean,
        content: "// Write your code here\n",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      pushLog(data.error || "Create failed");
      return;
    }
    setTree(data.tree || []);
    if (await openFile(clean, true)) setCenterView("file");
  };

  const deleteFile = async () => {
    if (!window.confirm(`Delete ${activePath}?`)) return;
    const deletedPath = activePath;
    const res = await fetch(
      `/api/buildos/files?userId=${encodeURIComponent(userId)}&problemId=${encodeURIComponent(problemId)}&path=${encodeURIComponent(deletedPath)}`,
      { method: "DELETE" }
    );
    const data = await res.json();
    if (!res.ok) {
      pushLog(data.error || "Delete failed");
      return;
    }
    delete unsavedChangesRef.current[deletedPath];
    const remainingTabs = openTabs.filter((t) => t !== deletedPath);
    setOpenTabs(remainingTabs);
    setTree(data.tree || []);
    const treeFiles = flattenFiles(data.tree || []);
    const next = remainingTabs[remainingTabs.length - 1] || treeFiles[0];
    if (next) {
      await openFile(next, true);
    } else {
      setActivePath("");
      setContent("");
      setCenterView("mission");
    }
  };

  const createFolder = async () => {
    const name = window.prompt("New folder path (e.g. components/ui)");
    if (!name) return;
    const clean = name.trim().replace(/^\/+|\/+$/g, "");
    try {
      const res = await fetch("/api/buildos/files", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          problemId,
          path: clean,
          isFolder: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushLog(data.error || "Create folder failed");
        alert(data.error || "Create folder failed");
        return;
      }
      setTree(data.tree || []);
      pushLog(`Created folder ${clean}`);
    } catch (err: any) {
      pushLog(err.message || "Create folder failed");
    }
  };

  const renameFile = async () => {
    const protectedFiles = new Set(["package.json", "app/page.tsx", "app/layout.tsx"]);
    if (protectedFiles.has(activePath)) {
      alert(`Cannot rename core file: ${activePath}`);
      return;
    }
    const newName = window.prompt(`Rename "${activePath}" to:`, activePath);
    if (!newName || newName.trim() === activePath) return;

    if (dirty && !(await saveFile())) return;

    try {
      const cleanNew = newName.trim().replace(/^\/+/, "");
      const res = await fetch("/api/buildos/files", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          problemId,
          oldPath: activePath,
          newPath: cleanNew,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        pushLog(data.error || "Rename failed");
        alert(data.error || "Rename failed");
        return;
      }
      setTree(data.tree || []);
      if (unsavedChangesRef.current[activePath] !== undefined) {
        unsavedChangesRef.current[cleanNew] = unsavedChangesRef.current[activePath];
        delete unsavedChangesRef.current[activePath];
      }
      setOpenTabs((prev) => prev.map((t) => (t === activePath ? cleanNew : t)));
      setActivePath(cleanNew);
      pushLog(`Renamed ${activePath} → ${cleanNew}`);
    } catch (err: any) {
      pushLog(err.message || "Rename failed");
    }
  };

  const handleSubmitStepEvidence = async (
    stepId: string,
    evidence: { type: NovaStepEvidenceType; value: string }
  ) => {
    if (submittingStepId) return;
    if (!activeNovaConversationId) {
      setSubmissionError("Nova's conversation is not ready yet. Try again in a moment.");
      return;
    }
    setSubmissionError(null);
    setSubmittingStepId(stepId);
    try {
      const response = await fetch("/api/nova/submission", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemId,
          conversationId: activeNovaConversationId,
          stepId,
          type: evidence.type,
          value: evidence.value,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Could not record your submission evidence.");
      }
      if (!data.implementationPlan || !Array.isArray(data.implementationPlan.steps)) {
        setSubmissionError("Evidence was recorded, but the updated mission status could not be loaded. Refresh to confirm it.");
        return;
      }
      setImplementationPlan(selectFirstIncompleteUnlockedStep(data.implementationPlan));
      setActivePlanStepId(stepId);
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : "Could not submit evidence. Check your connection and try again.");
    } finally {
      setSubmittingStepId(null);
    }
  };

  const handleReviewStep = async (stepId: string) => {
    if (reviewingStepId) return;
    if (!activeNovaConversationId) {
      setSubmissionError("Nova's conversation is not ready yet. Try again in a moment.");
      return;
    }
    setSubmissionError(null);
    setReviewingStepId(stepId);
    try {
      const response = await fetch("/api/nova/review", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemId,
          conversationId: activeNovaConversationId,
          stepId,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data?.ok) {
        throw new Error(data?.error || "Could not review your submission.");
      }
      if (data.implementationPlan && Array.isArray(data.implementationPlan.steps)) {
        // The plan returned by the review route is the Part 4 engine's output
        // (mission completed, next mission unlocked). Set it directly, then
        // refresh authoritative progress from the backend.
        setImplementationPlan(data.implementationPlan);
        setActivePlanStepId(data.implementationPlan.currentStepId || stepId);
        const progress = await fetchAuthoritativeProgress(problemId);
        if (progress.activeMissionId) {
          setActivePlanStepId(progress.activeMissionId);
        }
      } else if (data.reviewStatus) {
        // Non-approving verdicts return the review outcome without a new plan;
        // report feedback via Nova by reloading the mission's evidence state.
        if (data.feedback && typeof data.feedback === "string") {
          void sendNovaMessage(data.feedback, "PLAN", undefined, currentImplementationStep);
        }
      }
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : "Could not review evidence. Check your connection and try again.");
    } finally {
      setReviewingStepId(null);
    }
  };

  const rejectNovaProposal = (filePath: string, proposalId: string) => {
    setProposalStatuses((previous) => ({ ...previous, [proposalId]: "rejected" }));
    const stepId = proposalPlanSteps[proposalId];
    if (stepId) {
      void persistImplementationStatus(stepId, "rejected", { id: proposalId }).catch((error) => {
        console.error("[BuildOS] Could not persist implementation proposal rejection.", error);
        pushLog("Could not save Nova proposal rejection.");
      });
    }
    void fetch("/api/nova/activity", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        problemId,
        taskId: activeMission.id,
        type: "proposal_rejected",
        filePath,
      }),
    }).then((response) => {
      if (!response.ok) console.warn("[BuildOS] Could not persist Nova proposal rejection.");
    }).catch((error) => console.warn("[BuildOS] Could not persist Nova proposal rejection.", error));
  };

  const sendNovaMessage = async (
    textToSend?: string,
    modeOverride?: NovaMode,
    clientMessageIdOverride?: string,
    missionContext?: NovaImplementationStep
  ) => {
    const query = textToSend || novaInput;
    if (!query.trim() || novaLoading || !novaConversationReady || planInitializationState !== "ready" || !implementationPlan) return;
    const resolvedMode = modeOverride || inferNovaMode(query);

    shouldAutoScrollChatRef.current = true;
    const clientMessageId = clientMessageIdOverride || (
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2)}`
    );
    const userMsg = { role: "user" as const, content: query.trim(), clientMessageId };
    setNovaMessages((prev) => [...prev, userMsg]);
    if (!textToSend) setNovaInput("");
    setNovaLoading(true);

    try {
      const res = await fetch("/api/nova/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: addSelectedMissionContext(userMsg.content, missionContext || currentImplementationStep),
          conversationId: activeNovaConversationId,
          clientMessageId,
          context: {
            problemId,
            activeTaskId: implementationPlan ? undefined : activeMission.id,
            activeFile: activePath,
            activePlanStepId: missionContext?.id || currentImplementationStep?.id || activePlanStepId,
            mentorMode: resolvedMode,
            execution: {
              runtimeState,
              previewError: runError,
              saveError,
              logs: logs.slice(-16),
            },
          },
        }),
      });

      let data: any = null;
      try {
        data = await res.json();
      } catch {
        // Response was not JSON (e.g. Vercel 504 HTML Gateway Timeout)
      }

      if (res.ok && data?.ok && data.message) {
        if (typeof data.conversationId === "string") setNovaConversationId(data.conversationId);
        const responsePlan = data.implementationPlan && typeof data.implementationPlan === "object"
          ? data.implementationPlan as NovaImplementationPlan
          : null;
        const selectedResponsePlan = responsePlan ? selectFirstIncompleteUnlockedStep(responsePlan) : null;
        if (selectedResponsePlan) setImplementationPlan(selectedResponsePlan);
        setNovaMessages((prev) => [...prev, {
          role: "assistant",
          content: data.message,
          deliveryStatus: data.deliveryStatus === "failed" ? "failed" : "ok",
          linkedClientMessageId: data.deliveryStatus === "failed" ? clientMessageId : undefined,
        }]);
        const proposals = parseNovaProposals(data.message, novaMessages.length + 1);
        const proposalPlan = selectedResponsePlan || implementationPlan;
        const proposalStepId = proposalPlan?.currentStepId;
        for (const proposal of proposals) {
          setProposalStatuses((prev) => ({ ...prev, [proposal.id]: "pending" }));
          if (proposalStepId) {
            setProposalPlanSteps((prev) => ({ ...prev, [proposal.id]: proposalStepId }));
          }
        }
        if (proposalStepId && proposals.length > 0) {
          try {
            await persistImplementationStatus(proposalStepId, "awaiting_approval", {
              id: proposals[0].id,
              content: proposals[0].code,
            });
          } catch (error) {
            console.error("[BuildOS] Could not register Nova proposal for approval.", error);
            setProposalBaseErrors((prev) => ({
              ...prev,
              [proposals[0].id]: error instanceof Error ? error.message : "Could not register this proposal for approval.",
            }));
          }
        }
        await Promise.all(proposals.map(async (proposal) => {
          if (!flattenFiles(tree).includes(proposal.filePath)) {
            setProposalBases((prev) => ({ ...prev, [proposal.id]: null }));
            return;
          }
          try {
            const response = await fetch(
              `/api/buildos/files?problemId=${encodeURIComponent(problemId)}&path=${encodeURIComponent(proposal.filePath)}`
            );
            if (response.ok) {
              const file = await response.json();
              setProposalBases((prev) => ({ ...prev, [proposal.id]: String(file.content ?? "") }));
            } else if (response.status === 404) {
              setProposalBases((prev) => ({ ...prev, [proposal.id]: null }));
            } else {
              setProposalBaseErrors((prev) => ({ ...prev, [proposal.id]: "Could not load the current file. Applying is disabled until the comparison is available." }));
            }
          } catch {
            setProposalBaseErrors((prev) => ({ ...prev, [proposal.id]: "Could not load the current file. Applying is disabled until the comparison is available." }));
          }
        }));
      } else if (res.status === 504 || res.status === 408 || (!res.ok && !data)) {
        setNovaMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: "Generating complete code for an entire project exceeded the execution timeout limit. Please ask for one specific file or component at a time (e.g. 'Help me build the navbar' or 'Create the database schema') so I can generate clean, working code for you.",
            deliveryStatus: "failed",
            linkedClientMessageId: clientMessageId,
          },
        ]);
      } else {
        const errorMsg = data?.error || data?.message || "I'm having trouble analyzing this step right now. Try asking for a specific component or smaller step.";
        setNovaMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            content: errorMsg,
            deliveryStatus: "failed",
            linkedClientMessageId: clientMessageId,
          },
        ]);
      }
    } catch {
      setNovaMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: "Nova connection timed out. For large requests like generating entire projects, please ask for individual components or files one by one.",
          deliveryStatus: "failed",
          linkedClientMessageId: clientMessageId,
        },
      ]);
    } finally {
      setNovaLoading(false);
    }
  };

  const retryNovaMessage = (linkedClientMessageId: string) => {
    const failedUser = novaMessages.find((message) =>
      message.role === "user" && message.clientMessageId === linkedClientMessageId
    );
    if (!failedUser || novaLoading) return;
    // Remove BOTH the failed assistant bubble and the original user bubble, then
    // re-send the SAME user message with the SAME clientMessageId. The server
    // dedupes on clientMessageId, so the user message is never stored twice,
    // and the UI never shows a duplicate user bubble.
    setNovaMessages((prev) => prev.filter((message) =>
      !(message.role === "assistant" && message.linkedClientMessageId === linkedClientMessageId)
      && !(message.role === "user" && message.clientMessageId === linkedClientMessageId)
    ));
    void sendNovaMessage(failedUser.content, undefined, linkedClientMessageId);
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  const askNovaAboutStep = useCallback((
    step: NovaImplementationStep,
    question: string,
    mode: NovaMode
  ) => {
    if (!isDesktop) {
      setMobileNovaPanelOpen(true);
      setMobileExplorerOpen(false);
    }
    const status = implementationPlan ? getMissionStatus(implementationPlan, step) : "upcoming";
    const instruction = status === "blocked"
      ? "This mission is blocked by its prerequisites. Explain what must be completed first; do not guide me to start blocked work."
      : "Use the selected mission's objective, guide, files, and acceptance criteria in your answer.";
    void sendNovaMessage(`${question}\n\n${instruction}`, mode, undefined, step);
  }, [isDesktop, sendNovaMessage, implementationPlan]);

  const retryProjectInitialization = useCallback(async () => {
    if (retryingInitRef.current) return;
    retryingInitRef.current = true;
    setPlanInitializationState("loading");
    setPlanInitializationError(null);
    setMissingPrerequisiteTarget(null);
    try {
      const res = await fetch("/api/nova/preparation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          problemId,
          productName,
          problemStatement: problemData?.problemStatement,
        }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !(data as any)?.ok) {
        const errMsg = sanitizeInitializationError(
          (data as any)?.error ||
            "Nova could not generate your build roadmap right now. Check your connection or API configuration and click Retry."
        );
        const missingTarget = parseMissingPrerequisiteInfo(data, errMsg);
        if (missingTarget) {
          setMissingPrerequisiteTarget(missingTarget);
          if (onGoToJourneyStepRef.current) {
            onGoToJourneyStepRef.current(missingTarget.step, errMsg);
            return;
          }
        }
        setPlanInitializationError(errMsg);
        setPlanInitializationState("error");
        return;
      }
      // Preparation succeeded: reload the roadmap and progress.
      setPlanInitializationAttempt((attempt) => attempt + 1);
    } catch {
      setPlanInitializationError("Could not reach the preparation service. Check your connection and try again.");
      setPlanInitializationState("error");
    } finally {
      retryingInitRef.current = false;
    }
  }, [problemId, productName, problemData?.problemStatement]);

  useEffect(() => {
    const startTimer = window.setTimeout(() => void ensure(false), 0);
    return () => {
      window.clearTimeout(startTimer);
      fetch("/api/buildos/lifecycle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, problemId, action: "stop" }),
      }).catch(() => {});
    };
  }, [ensure, userId, problemId]);

  useEffect(() => {
    if (!dirty) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      saveFile();
    }, 1200);
    return () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content, dirty]);

  const isRunInProgress = runtimeState === "SAVING" || runtimeState === "STARTING";

  useEffect(() => {
    if (!previewHtml || runtimeState !== "STARTING") return;
    const timer = window.setTimeout(() => {
      setRuntimeState((current) => current === "STARTING" ? "FAILED" : current);
      setRunError((current) => current || "Preview did not send a ready signal. Check the Console and try again.");
    }, 15_000);
    return () => window.clearTimeout(timer);
  }, [previewHtml, previewKey, runtimeState]);

  useEffect(() => {
    const handleWorkspaceShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (dirty) void saveFile();
      } else if ((event.ctrlKey || event.metaKey) && (event.key === "`" || event.key === "~")) {
        event.preventDefault();
        setBottomPanelOpen((open) => !open);
      }
    };

    window.addEventListener("keydown", handleWorkspaceShortcut);
    return () => window.removeEventListener("keydown", handleWorkspaceShortcut);
  }, [dirty, saveFile]);

  return (
    <div className="buildos-shell relative flex h-full min-h-0 w-full flex-col select-none overflow-hidden bg-white font-sans text-zinc-900">
      {/* ==================== GLOBAL WORKSPACE HEADER ==================== */}
      <header className="z-10 flex h-[60px] shrink-0 items-center gap-2 border-b border-zinc-200 bg-white px-2 text-xs sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <Link
            href="/"
            aria-label="MakeMistakes home"
            title="MakeMistakes home"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-700 text-white transition-colors hover:bg-teal-600"
          >
            <TerminalIcon className="h-4 w-4" />
          </Link>

          <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
            <span className="min-w-0 truncate text-sm font-semibold text-zinc-900">{productName}</span>
            <Link
              href="/dashboard"
              aria-label="Go to Dashboard"
              title="Go to Dashboard"
              className="inline-flex shrink-0 items-center gap-1 rounded border border-zinc-200 bg-white px-2 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:border-emerald-500 hover:bg-emerald-50 hover:text-emerald-800"
            >
              Go to Dashboard
            </Link>
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end">
          {onComplete && (
            <button
              type="button"
              onClick={onComplete}
              aria-label="Continue to the next journey phase"
              className="inline-flex items-center rounded border border-zinc-300 px-2 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 sm:px-2.5"
            >
              <span className="hidden min-[480px]:inline">Continue</span>
              <span className="min-[480px]:hidden">→</span>
            </button>
          )}
        </div>
      </header>

      {saveError && (
        <div role="alert" className="flex shrink-0 items-center justify-between gap-3 border-b border-rose-200 bg-rose-50 px-3 py-1.5 text-[11px] text-rose-800">
          <span>Workspace save failed: {saveError}</span>
          <button type="button" onClick={saveFile} className="shrink-0 underline underline-offset-2">Retry</button>
        </div>
      )}

      {/* ==================== BOOTING STATE ==================== */}
      {phase === "booting" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-white p-8">
          <Loader2 className="h-8 w-8 animate-spin text-green-400" />
          <p className="text-sm font-semibold text-zinc-900">Preparing your BuildOS workspace…</p>
          <p className="max-w-md text-center text-xs text-zinc-600">
            Restoring your project files, saved plan, and Nova conversation.
          </p>
        </div>
      )}

      {/* ==================== ERROR STATE ==================== */}
      {phase === "error" && (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 bg-white p-8">
          <AlertTriangle className="h-8 w-8 text-amber-400" />
          <p className="text-sm text-zinc-900">BuildOS workspace could not be prepared</p>
          {initError && (
            <p className="max-w-md text-center text-xs text-zinc-600">{initError}</p>
          )}
          <button
            type="button"
            onClick={() => void ensure(true)}
            className="rounded-lg bg-green-700 px-4 py-2 text-xs font-semibold text-white hover:bg-green-600"
          >
            Retry Workspace Setup
          </button>
        </div>
      )}

      {/* ==================== PRODUCT BUILDING WORKSPACE ==================== */}
      {phase === "ready" && (
        <div ref={workspaceLayoutRef} className="relative flex min-h-0 flex-1 overflow-hidden bg-white">
          {!isDesktop && (showExplorer || showNovaPanel) && (
            <button
              type="button"
              aria-label="Close open workspace panel"
              onClick={() => {
                setMobileExplorerOpen(false);
                setMobileNovaPanelOpen(false);
              }}
              className="absolute inset-0 z-10 bg-zinc-900/20 lg:hidden"
            />
          )}

          {showExplorer && (
            <aside
              id="buildos-explorer"
              aria-label="Project roadmap"
              className="absolute inset-y-0 left-0 z-20 flex w-[min(88vw,390px)] min-h-0 shrink-0 flex-col border-r border-zinc-200 bg-white shadow-xl lg:relative lg:inset-auto lg:z-auto lg:w-auto lg:shadow-none"
              style={isDesktop ? { width: displayedExplorerWidth, flexBasis: displayedExplorerWidth } : undefined}
            >
              <header className="flex h-[54px] shrink-0 items-center justify-between border-b border-zinc-200 px-4">
                <div>
                  <h2 className="text-[13px] font-semibold text-zinc-900">Project roadmap</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileExplorerOpen(false)}
                  aria-label="Close project roadmap"
                  className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 lg:hidden"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              </header>

              <div className="flex shrink-0 items-center gap-1 border-b border-zinc-200 px-3 py-2" role="tablist" aria-label="Project navigation">
                <button
                  type="button"
                  role="tab"
                  aria-selected={explorerTab === "roadmap"}
                  onClick={() => setExplorerTab("roadmap")}
                  className={`rounded-md px-3 py-1.5 text-[11px] font-medium transition-colors ${
                    explorerTab === "roadmap" ? "bg-emerald-50 text-emerald-800" : "text-zinc-500 hover:bg-zinc-50 hover:text-zinc-800"
                  }`}
                >
                  Roadmap
                </button>
              </div>

              {explorerTab === "roadmap" ? (
                <NovaImplementationRoadmap
                  plan={implementationPlan}
                  selectedStepId={currentImplementationStep?.id}
                  onSelectStep={selectPlanStep}
                />
              ) : (
                <>
                  <div className="flex shrink-0 items-center justify-between border-b border-[#252D27] px-3 py-2">
                    <span className="text-[10px] font-medium text-zinc-500">Workspace files</span>
                    <div className="flex items-center gap-1">
                      <button type="button" onClick={createFile} aria-label="Create file" title="New file" className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-emerald-300">
                        <FilePlus className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={createFolder} aria-label="Create folder" title="New folder" className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-emerald-300">
                        <FolderPlus className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={renameFile} aria-label="Rename active file" title="Rename active file" className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-amber-300">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button type="button" onClick={deleteFile} aria-label="Delete active file" title="Delete active file" className="rounded p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-rose-300">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto p-2">
                    <FileTree
                      nodes={tree}
                      active={activePath}
                      onOpen={(path) => {
                        void openFile(path).then((opened) => {
                          if (!opened) return;
                          setCenterView("file");
                          if (!isDesktop) setMobileExplorerOpen(false);
                        });
                      }}
                      collapsedPaths={collapsedFolders}
                      onToggleCollapse={toggleFolderCollapse}
                    />
                    {tree.length === 0 && (
                      <p className="px-2 py-4 text-[11px] leading-5 text-zinc-500">No workspace files are available yet.</p>
                    )}
                  </div>
                </>
              )}
            </aside>
          )}

          {isDesktop && showExplorer && (
            <PanelResizeHandle
              orientation="vertical"
              label="Resize project roadmap"
              value={displayedExplorerWidth}
              min={260}
              max={maxExplorerWidth}
              onResizeStart={(event) => beginPanelResize("explorer", event)}
              onResizeBy={(delta) => resizePanelBy("explorer", delta)}
              onReset={() => setExplorerWidth(280)}
            />
          )}

          <main ref={mainWorkspaceRef} className="flex min-w-0 flex-1 flex-col bg-white">
            {!isDesktop && (
              <nav className="flex shrink-0 items-center gap-2 border-b border-zinc-200 bg-white px-3 py-2" aria-label="Workspace panels">
                <button type="button" onClick={() => { setExplorerTab("roadmap"); setMobileNovaPanelOpen(false); setMobileExplorerOpen(true); }} className="rounded-md border border-zinc-200 px-2.5 py-1.5 text-[10px] font-medium text-zinc-700 hover:bg-zinc-50">
                  Roadmap
                </button>
                <button type="button" onClick={() => { setMobileExplorerOpen(false); setMobileNovaPanelOpen(true); }} className="ml-auto rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[10px] font-medium text-emerald-800">
                  Nova
                </button>
              </nav>
            )}

            {centerView === "file" ? (
              <div className="flex min-h-0 flex-1 flex-col">
                <header className="flex min-h-[54px] shrink-0 items-center gap-3 border-b border-zinc-200 bg-white px-3 sm:px-5">
                  <button
                    type="button"
                    onClick={() => setCenterView("mission")}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md px-2 py-1.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100"
                  >
                    <ArrowLeft className="h-3.5 w-3.5" />
                    Mission
                  </button>
                  <span className="h-5 w-px bg-zinc-200" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[11px] text-zinc-700">{activePath || "No file selected"}</span>
                  <span className={`hidden text-[10px] sm:inline ${dirty ? "text-amber-700" : "text-zinc-500"}`}>
                    {dirty ? "Unsaved changes" : "Saved"}
                  </span>
                  <button
                    type="button"
                    onClick={() => void saveFile()}
                    disabled={!dirty}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-emerald-500 px-3 py-1.5 text-[10px] font-semibold text-zinc-950 hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <Save className="h-3 w-3" />
                    Save
                  </button>
                </header>
                <textarea
                  value={content}
                  onChange={(event) => {
                    updateEditorContent(event.target.value);
                    setDirty(true);
                  }}
                  spellCheck={false}
                  aria-label={`Project file editor: ${activePath}`}
                  className="min-h-0 flex-1 resize-none bg-white p-5 font-mono text-[12px] leading-6 text-zinc-800 outline-none selection:bg-emerald-100 sm:p-7"
                  placeholder="Select a project file to view or edit it."
                />
              </div>
            ) : centerView === "mission" && implementationPlan && currentImplementationStep ? (
              <NovaMissionWorkspace
                plan={implementationPlan}
                step={currentImplementationStep}
                stepIndex={implementationPlan.steps.findIndex((step) => step.id === currentImplementationStep.id)}
                progressLabel={`${implementationPlan.steps.filter((step) => step.status === "completed").length}/${implementationPlan.steps.length}`}
                evidence={currentImplementationStep.evidence}
                onSubmit={(stepId, evidence) => void handleSubmitStepEvidence(stepId, evidence)}
                onReview={(stepId) => void handleReviewStep(stepId)}
                reviewBusy={Boolean(reviewingStepId)}
                busy={Boolean(submittingStepId)}
                submissionError={submissionError}
              />
            ) : planInitializationState === "ready" && implementationPlan && currentImplementationStep ? (
              <ProjectOverview
                problemId={problemId}
                productName={productName}
                problemData={problemData}
                journeyPhases={journeyContextAuthoritative ? journeyPhases : null}
                plan={implementationPlan}
                firstMission={currentImplementationStep}
                onOpenMission={() => selectPlanStep(currentImplementationStep)}
              />
            ) : planInitializationState === "error" ? (
              <section className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-12 text-center">
                <AlertTriangle className="h-8 w-8 text-amber-600" />
                <h1 className="mt-4 text-lg font-semibold text-zinc-900">BuildOS could not initialize</h1>
                <p role="alert" className="mt-2 max-w-lg text-[13px] leading-6 text-zinc-600">
                  {planInitializationError || "The saved project plan could not be loaded."}
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
                  {missingPrerequisiteTarget && (
                    <button
                      type="button"
                      onClick={() => {
                        if (onGoToJourneyStepRef.current) {
                          onGoToJourneyStepRef.current(
                            missingPrerequisiteTarget.step,
                            planInitializationError || `Complete ${missingPrerequisiteTarget.phaseName} to continue.`
                          );
                        } else if (typeof window !== "undefined") {
                          window.location.href = `/journey/${encodeURIComponent(problemId)}?step=${missingPrerequisiteTarget.step}`;
                        }
                      }}
                      className="rounded-md bg-teal-700 px-4 py-2 text-[12px] font-semibold text-white hover:bg-teal-800"
                    >
                      Go to {missingPrerequisiteTarget.phaseName} (Step {missingPrerequisiteTarget.step}) →
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void retryProjectInitialization()}
                    className="rounded-md bg-emerald-700 px-4 py-2 text-[12px] font-semibold text-white hover:bg-emerald-800"
                  >
                    Retry project initialization
                  </button>
                </div>
              </section>
            ) : (
              <section className="flex min-h-0 flex-1 flex-col items-center justify-center px-6 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50">
                  <Sparkles className="h-5 w-5 text-emerald-700" />
                </div>
                <p className="mt-5 text-[10px] font-semibold uppercase tracking-[0.16em] text-emerald-700">Mission workspace</p>
                <h1 className="mt-2 max-w-md text-xl font-semibold tracking-tight text-zinc-900">
                  Preparing your project workspace
                </h1>
                <p className="mt-2 max-w-md text-[13px] leading-6 text-zinc-600">
                  Nova is loading the saved project context and implementation plan for this workspace.
                </p>
                <Loader2 className="mt-4 h-5 w-5 animate-spin text-emerald-700" />
              </section>
            )}
          </main>

          {isDesktop && showNovaPanel && (
            <PanelResizeHandle
              orientation="vertical"
              label="Resize Nova assistant"
              reverseKeyboard
              value={displayedNovaPanelWidth}
              min={320}
              max={maxNovaPanelWidth}
              onResizeStart={(event) => beginPanelResize("nova", event)}
              onResizeBy={(delta) => resizePanelBy("nova", delta)}
              onReset={() => setNovaPanelWidth(340)}
            />
          )}

          {showNovaPanel && (
            <aside
              id="buildos-nova"
              aria-label="Nova AI assistant"
              className="absolute inset-y-0 right-0 z-20 flex w-[min(90vw,360px)] min-h-0 shrink-0 flex-col overflow-hidden border-l border-zinc-200 bg-white shadow-xl lg:relative lg:inset-auto lg:z-auto lg:w-auto lg:shadow-none"
              style={isDesktop ? { width: displayedNovaPanelWidth, flexBasis: displayedNovaPanelWidth } : undefined}
            >
              <header className="flex h-[54px] shrink-0 items-center justify-between border-b border-zinc-200 px-4">
                <div className="flex items-center gap-2.5">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-emerald-50">
                    <Sparkles className="h-3.5 w-3.5 text-emerald-700" />
                  </span>
                  <div>
                    <h2 className="text-[13px] font-semibold text-zinc-900">Nova</h2>
                    <p className="text-[9px] text-zinc-500">Product building assistant</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileNovaPanelOpen(false)}
                  aria-label="Close Nova assistant"
                  className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-800 lg:hidden"
                >
                  <PanelRightClose className="h-4 w-4" />
                </button>
              </header>

              <div className="shrink-0 border-b border-zinc-200 px-4 py-3">
                <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-zinc-500">Project context</p>
                <p className="mt-1 truncate text-[12px] font-medium text-zinc-900">{workspace.productName}</p>
                {implementationPlan?.objective && (
                  <p className="mt-1 line-clamp-2 text-[10px] leading-4 text-zinc-600">{implementationPlan.objective}</p>
                )}
              </div>

              <div className="shrink-0 border-b border-zinc-200 bg-emerald-50/60 px-4 py-3">
                <p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-emerald-700">Selected mission</p>
                {planInitializationState === "ready" && currentImplementationStep ? (
                  <>
                    <p className="mt-1.5 line-clamp-2 text-[11px] font-medium leading-5 text-zinc-900">{currentImplementationStep.title}</p>
                    <p className="mt-1 truncate text-[9px] text-zinc-500">
                      {currentImplementationStep.phase || "Phase not assigned"}
                      {currentImplementationStep.role ? ` · ${currentImplementationStep.role}` : ""}
                    </p>
                  </>
                ) : (
                  <p className="mt-1.5 text-[10px] text-zinc-500">
                    {planInitializationState === "error"
                      ? "No active mission until project initialization succeeds."
                      : "Mission context will appear when a saved plan is available."}
                  </p>
                )}
              </div>

              {currentImplementationStep && (
                <div className="shrink-0 border-b border-zinc-200 px-3 py-2.5">
                  <p className="mb-1.5 px-1 text-[9px] font-medium uppercase tracking-wide text-zinc-500">Ask about this mission</p>
                  <div className="flex flex-wrap gap-1.5">
                    <button type="button" onClick={() => askNovaAboutStep(currentImplementationStep, "Explain the objective and why this mission matters.", "UNDERSTAND")} className="rounded-full border border-zinc-200 bg-white px-2.5 py-1.5 text-[9px] text-zinc-700 hover:border-emerald-300 hover:text-emerald-800">Explain it</button>
                    <button type="button" onClick={() => askNovaAboutStep(currentImplementationStep, "Break the execution guide into clear next actions.", "PLAN")} className="rounded-full border border-zinc-200 bg-white px-2.5 py-1.5 text-[9px] text-zinc-700 hover:border-emerald-300 hover:text-emerald-800">Next actions</button>
                    <button type="button" onClick={() => askNovaAboutStep(currentImplementationStep, "Help me understand how this mission will be evaluated.", "VERIFY")} className="rounded-full border border-zinc-200 bg-white px-2.5 py-1.5 text-[9px] text-zinc-700 hover:border-emerald-300 hover:text-emerald-800">Review criteria</button>
                  </div>
                </div>
              )}

              {welcomeError && (
                <div role="alert" className="shrink-0 border-b border-amber-200 bg-amber-50 px-3 py-2 text-[10px] leading-4 text-amber-900">
                  <p>{welcomeError}</p>
                  <button
                    type="button"
                    onClick={() => setPlanInitializationAttempt((attempt) => attempt + 1)}
                    className="mt-1 font-semibold underline underline-offset-2"
                  >
                    Retry Nova&apos;s project welcome
                  </button>
                </div>
              )}

              <div
                ref={chatScrollRef}
                onScroll={(event) => {
                  const container = event.currentTarget;
                  shouldAutoScrollChatRef.current =
                    container.scrollHeight - container.scrollTop - container.clientHeight < 96;
                }}
                aria-label="Nova conversation"
                aria-live="polite"
                className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-white p-3"
              >
                {displayedNovaMessages.map((message, index) => {
                  const proposals = message.role === "assistant" ? parseNovaProposals(message.content, index) : [];
                  return (
                    <div key={index} className={`flex flex-col gap-2 ${message.role === "user" ? "items-end" : "items-stretch"}`}>
                      <div className={`max-w-full rounded-xl px-3 py-2.5 text-[11px] leading-5 ${
                        message.role === "user"
                          ? "ml-8 border border-emerald-200 bg-emerald-50 text-emerald-950"
                          : "border border-zinc-200 bg-zinc-50 text-zinc-800"
                      }`}>
                        <NovaMessageContent content={message.content} omitCodeBlocks={proposals.length > 0} />
                      </div>

                      {message.role === "assistant" && message.deliveryStatus === "failed" && message.linkedClientMessageId && (
                        <div className="flex items-center justify-between gap-2 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-2 text-[10px] text-rose-800">
                          <span>Nova could not complete this reply.</span>
                          <button
                            type="button"
                            onClick={() => retryNovaMessage(message.linkedClientMessageId!)}
                            disabled={novaLoading}
                            className="shrink-0 rounded border border-rose-300 px-2 py-1 font-medium hover:bg-rose-100 disabled:opacity-50"
                          >
                            Retry
                          </button>
                        </div>
                      )}

                      {proposals.map((proposal) => (
                        <CodeProposal
                          key={proposal.id}
                          filePath={proposal.filePath}
                          code={proposal.code}
                          baseContent={proposalBases[proposal.id]}
                          baseError={proposalBaseErrors[proposal.id]}
                          status={proposalStatuses[proposal.id] || "pending"}
                          applying={applyingProposal === proposal.id}
                          onApply={() => applyNovaProposal(proposal)}
                          onReject={() => rejectNovaProposal(proposal.filePath, proposal.id)}
                          onRequestRevision={() => {
                            rejectNovaProposal(proposal.filePath, proposal.id);
                            void sendNovaMessage(
                              `Please revise the proposal for ${proposal.filePath}. Keep the change focused and explain what you changed.`,
                              "BUILD"
                            );
                          }}
                        />
                      ))}
                    </div>
                  );
                })}
                {novaLoading && (
                  <div className="flex items-center gap-2 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-[11px] text-zinc-600">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />
                    Nova is thinking…
                  </div>
                )}
              </div>

              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  sendNovaMessage();
                }}
                className="shrink-0 border-t border-zinc-200 bg-white p-3"
              >
                <div className="flex items-end gap-2">
                  <textarea
                    rows={2}
                    value={novaInput}
                    disabled={novaLoading || !novaConversationReady || planInitializationState !== "ready"}
                    onChange={(event) => setNovaInput(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                    aria-label="Message Nova"
                    placeholder={
                      planInitializationState === "error"
                        ? "Resolve project initialization above to chat with Nova"
                        : "Ask Nova about your product…"
                    }
                    className="max-h-28 min-h-10 flex-1 resize-y overflow-y-auto rounded-lg border border-zinc-300 bg-white px-3 py-2 text-[11px] leading-5 text-zinc-800 outline-none placeholder:text-zinc-400 focus:border-emerald-500 disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!novaInput.trim() || novaLoading || !novaConversationReady || planInitializationState !== "ready"}
                    aria-label={
                      planInitializationState === "error"
                        ? "Project initialization failed"
                        : !novaConversationReady || planInitializationState !== "ready"
                          ? "Loading conversation"
                          : novaLoading
                            ? "Nova is responding"
                            : "Send message"
                    }
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {novaLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <p className="mt-1.5 px-1 text-[9px] text-zinc-600">Enter to send · Shift + Enter for a new line</p>
              </form>
            </aside>
          )}
        </div>
      )}

      {/* Retained legacy workspace code is deliberately not rendered in this mission-focused experience. */}
      {false && phase === "ready" && (
        <div ref={workspaceLayoutRef} className="relative flex min-h-0 flex-1 overflow-hidden">
          {!isDesktop && (showExplorer || showNovaPanel) && (
            <button
              type="button"
              aria-label="Close open workspace panel"
              onClick={() => {
                setMobileExplorerOpen(false);
                setMobileNovaPanelOpen(false);
              }}
              className="absolute inset-0 z-10 bg-black/50 lg:hidden"
            />
          )}

          {/* ==================== 1. PROJECT EXPLORER ==================== */}
          {showExplorer && (
            <aside
              id="buildos-explorer"
              className="absolute inset-y-0 left-0 z-20 flex w-[min(88vw,480px)] min-h-0 shrink-0 select-none flex-col border-r border-[#252D27] bg-[#101310] shadow-2xl lg:relative lg:inset-auto lg:z-auto lg:w-auto lg:shadow-none"
              style={isDesktop ? { width: displayedExplorerWidth, flexBasis: displayedExplorerWidth } : undefined}
            >
              <section className="flex min-h-0 flex-1 flex-col">
                {/* Project Explorer */}
                <div className="flex h-9 shrink-0 items-center justify-between border-b border-zinc-800/80 px-3 text-xs font-semibold text-zinc-300">
                  {showMissionWorkspace ? (
                    <div className="flex items-center gap-1" role="tablist" aria-label="Workspace panels">
                      <button
                        type="button"
                        role="tab"
                        aria-selected={explorerTab === "files"}
                        onClick={() => setExplorerTab("files")}
                        className={`rounded px-2 py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors ${explorerTab === "files" ? "bg-emerald-950 text-emerald-300" : "text-zinc-400 hover:text-zinc-200"}`}
                      >
                        Files
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={explorerTab === "roadmap"}
                        onClick={() => setExplorerTab("roadmap")}
                        className={`rounded px-2 py-1 text-[10px] font-semibold uppercase tracking-wider transition-colors ${explorerTab === "roadmap" ? "bg-emerald-950 text-emerald-300" : "text-zinc-400 hover:text-zinc-200"}`}
                      >
                        Roadmap
                      </button>
                    </div>
                  ) : (
                    <span className="uppercase tracking-wider text-[10px] text-zinc-400 font-mono">PROJECT EXPLORER</span>
                  )}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMobileExplorerOpen(false)}
                      aria-label="Close project explorer"
                      className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 lg:hidden"
                    >
                      <PanelLeftClose className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={createFile}
                      className="p-1 text-zinc-400 hover:text-green-300 hover:bg-zinc-800/60 rounded"
                      aria-label="Create file"
                      title="New File"
                    >
                      <FilePlus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={createFolder}
                      className="p-1 text-zinc-400 hover:text-green-300 hover:bg-zinc-800/60 rounded"
                      aria-label="Create folder"
                      title="New Folder"
                    >
                      <FolderPlus className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={renameFile}
                      className="p-1 text-zinc-400 hover:text-amber-300 hover:bg-zinc-800/60 rounded"
                      aria-label="Rename active file"
                      title="Rename Active File"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={deleteFile}
                      className="p-1 text-zinc-400 hover:text-rose-400 hover:bg-zinc-800/60 rounded"
                      aria-label="Delete active file"
                      title="Delete File"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto p-2">
                  {explorerTab === "roadmap" && implementationPlan ? (
                    <NovaImplementationRoadmap
                      plan={implementationPlan}
                      onSelectStep={selectPlanStep}
                      onAskNova={(step) => {
                        selectPlanStep(step);
                        void sendNovaMessage(
                          `Help me with the mission \"${step.title}\". What exactly should I build, why, and how will it be evaluated?`,
                          "PLAN",
                          undefined,
                          step
                        );
                      }}
                    />
                  ) : (
                    <FileTree
                      nodes={tree}
                      active={activePath}
                      onOpen={(path) => openFile(path)}
                      collapsedPaths={collapsedFolders}
                      onToggleCollapse={toggleFolderCollapse}
                    />
                  )}
                </div>
              </section>
            </aside>
          )}

          {isDesktop && showExplorer && (
            <PanelResizeHandle
              orientation="vertical"
              label="Resize project explorer"
              value={displayedExplorerWidth}
              min={260}
              max={maxExplorerWidth}
              onResizeStart={(event) => beginPanelResize("explorer", event)}
              onResizeBy={(delta) => resizePanelBy("explorer", delta)}
              onReset={() => setExplorerWidth(320)}
            />
          )}

          {/* ==================== 2. CENTRAL CODE EDITOR & BOTTOM PANEL ==================== */}
          <main ref={mainWorkspaceRef} className="flex min-w-[320px] flex-1 flex-col bg-[#090B0A]">
            <div className="flex shrink-0 items-center gap-2 border-b border-zinc-800/80 bg-[#101310] px-2 py-1 lg:hidden">
              <button
                type="button"
                onClick={() => {
                  setMobileNovaPanelOpen(false);
                  setMobileExplorerOpen(true);
                }}
                aria-controls="buildos-explorer"
                className="rounded border border-zinc-700 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Project Explorer
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileExplorerOpen(false);
                  setMobileNovaPanelOpen(true);
                }}
                aria-controls="buildos-nova"
                className="rounded border border-zinc-700 px-2 py-1 text-[10px] font-medium text-zinc-300 hover:bg-zinc-800"
              >
                Nova Chat
              </button>
            </div>
            {implementationPlan && currentImplementationStep ? (
              <NovaMissionWorkspace
                plan={implementationPlan!}
                step={currentImplementationStep!}
                stepIndex={implementationPlan!.steps.findIndex((s) => s.id === currentImplementationStep!.id)}
                progressLabel={`${implementationPlan!.steps.filter((s) => s.status === "completed").length}/${implementationPlan!.steps.length}`}
                evidence={currentImplementationStep!.evidence}
                onSubmit={(stepId, evidence) => void handleSubmitStepEvidence(stepId, evidence)}
                onReview={(stepId) => void handleReviewStep(stepId)}
                reviewBusy={Boolean(reviewingStepId)}
                busy={isRunInProgress}
                reviewStatus={
                  currentImplementationStep!.status === "completed"
                    ? "approved"
                    : currentImplementationStep!.status === "validation_failed"
                    ? "changes_required"
                    : currentImplementationStep!.evidence?.value
                    ? "submitted"
                    : "not_submitted"
                }
              />
            ) : (
              <>
                {/* Multi-Tab Bar */}
            <div className="flex items-center h-8 bg-[#101310] border-b border-zinc-800/80 overflow-x-auto shrink-0 select-none">
              {openTabs.map((tabPath) => {
                const isActive = activePath === tabPath;
                const fileName = tabPath.split("/").pop() || tabPath;
                return (
                  <div
                    key={tabPath}
                    onClick={() => openFile(tabPath)}
                    className={`group flex items-center gap-2 px-3 py-1.5 border-r border-zinc-800/80 text-xs font-mono cursor-pointer transition-colors ${
                      isActive
                        ? "bg-[#090B0A] text-green-300 font-semibold border-t-2 border-t-green-500"
                        : "bg-[#151A16] text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                    }`}
                  >
                    <FileCode className="h-3.5 w-3.5 text-green-500/80 shrink-0" />
                    <span className="truncate max-w-[130px]">{fileName}</span>
                    {isActive && dirty && <span className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
                    {openTabs.length > 1 && (
                      <button
                        type="button"
                        onClick={(e) => closeTab(tabPath, e)}
                        className="opacity-0 group-hover:opacity-100 hover:text-rose-400 p-0.5 rounded text-zinc-500"
                      >
                        ×
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-zinc-800/80 bg-[#101310] px-2 sm:px-3">
              <div className="flex min-w-0 items-center gap-2 truncate text-[10px] text-zinc-500">
                <span className="hidden sm:inline">app</span>
                <span className="hidden sm:inline">›</span>
                <span className="truncate font-mono text-zinc-300">{activePath}</span>
              </div>
              <div className="flex shrink-0 items-center gap-1 rounded-md border border-zinc-800 bg-[#090B0A] p-0.5" role="group" aria-label="Workspace view">
                {(["code", "preview", "split"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setWorkspaceMode(mode)}
                    aria-pressed={workspaceMode === mode}
                    className={`rounded px-2 py-1 text-[10px] font-medium capitalize transition-colors ${
                      workspaceMode === mode
                        ? "bg-emerald-950 text-emerald-300 ring-1 ring-inset ring-emerald-700/70"
                        : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                    }`}
                  >
                    {mode}
                  </button>
                ))}
              </div>
              {workspaceMode !== "code" && (
                <div className="hidden shrink-0 items-center gap-1 rounded border border-zinc-800 bg-zinc-900 p-0.5 sm:flex">
                  <button
                    type="button"
                    onClick={() => setDeviceMode("desktop")}
                    aria-label="Desktop preview viewport"
                    aria-pressed={deviceMode === "desktop"}
                    className={`rounded p-1 ${deviceMode === "desktop" ? "bg-zinc-800 text-green-300" : "text-zinc-400 hover:text-zinc-200"}`}
                  >
                    <Monitor className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeviceMode("tablet")}
                    aria-label="Tablet preview viewport"
                    aria-pressed={deviceMode === "tablet"}
                    className={`rounded p-1 ${deviceMode === "tablet" ? "bg-zinc-800 text-green-300" : "text-zinc-400 hover:text-zinc-200"}`}
                  >
                    <Tablet className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeviceMode("mobile")}
                    aria-label="Mobile preview viewport"
                    aria-pressed={deviceMode === "mobile"}
                    className={`rounded p-1 ${deviceMode === "mobile" ? "bg-zinc-800 text-green-300" : "text-zinc-400 hover:text-zinc-200"}`}
                  >
                    <Smartphone className="h-3 w-3" />
                  </button>
                </div>
              )}
              <button
                type="button"
                onClick={runProject}
                disabled={isRunInProgress}
                aria-label="Run project"
                title="Run project"
                className="inline-flex shrink-0 items-center gap-1 rounded bg-emerald-500 px-2 py-1 text-[10px] font-semibold text-zinc-950 transition-colors hover:bg-emerald-400 disabled:cursor-wait disabled:opacity-50"
              >
                {isRunInProgress ? <Loader2 className="h-3 w-3 animate-spin" /> : <Play className="h-3 w-3 fill-current" />}
                <span>Run</span>
              </button>
            </div>

            <div className="flex min-h-0 flex-1 overflow-hidden">
              <section
                aria-label="Code editor"
                className={`relative min-h-0 min-w-0 flex-1 bg-[#090B0A] ${workspaceMode === "preview" ? "hidden" : ""}`}
                style={workspaceMode === "split" ? { flexBasis: `${splitRatio}%`, flexGrow: 0 } : undefined}
              >
                  <textarea
                    value={content}
                    onChange={(e) => {
                      updateEditorContent(e.target.value);
                      setDirty(true);
                    }}
                    spellCheck={false}
                    aria-label={`Code editor: ${activePath}`}
                    className="h-full w-full resize-none border-none bg-[#090B0A] p-4 font-mono text-xs leading-relaxed text-zinc-100 outline-none selection:bg-green-900/60"
                    placeholder="// Write your component code here..."
                  />
                  <div className="absolute right-3 top-2 flex items-center gap-2 rounded border border-zinc-800 bg-zinc-900/80 px-2.5 py-1 font-mono text-[10px] text-zinc-400 backdrop-blur">
                    <span>{activePath}</span>
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="text-zinc-400 hover:text-zinc-200"
                      title="Copy Code"
                    >
                      {copied ? "Copied!" : <Copy className="h-3 w-3" />}
                    </button>
                  </div>
              </section>
              {workspaceMode === "split" && (
                <PanelResizeHandle
                  orientation="vertical"
                  label="Resize code editor and live preview"
                  value={splitRatio}
                  min={30}
                  max={70}
                  onResizeStart={(event) => beginPanelResize("split", event)}
                  onResizeBy={(delta) => resizePanelBy("split", delta)}
                  onReset={() => setSplitRatio(50)}
                />
              )}
              <section
                aria-label="Live preview"
                className={`min-h-0 min-w-0 flex-1 bg-[#090B0A] ${workspaceMode === "code" ? "hidden" : ""} ${workspaceMode === "split" ? "border-l border-[#252D27]" : ""}`}
              >
                <PreviewPane
                  previewHtml={previewHtml}
                  runtimeState={runtimeState}
                  runError={runError}
                  isRunInProgress={isRunInProgress}
                  previewKey={previewKey}
                  previewRef={previewRef}
                  deviceMode={deviceMode}
                  runProject={runProject}
                  refreshPreview={() => {
                    if (!previewHtml) return;
                    setRunError(null);
                    setRuntimeState("STARTING");
                    setPreviewKey(Date.now());
                  }}
                />
              </section>
            </div>

            {/* ==================== 3. BOTTOM DOCK (PREVIEW / CONSOLE / TESTS) ==================== */}
            {bottomPanelOpen && (
              <PanelResizeHandle
                orientation="horizontal"
                label="Resize developer console"
                value={bottomPanelHeight}
                min={150}
                max={Math.max(150, Math.min(520, (mainWorkspaceRef.current?.clientHeight ?? 800) - 180))}
                onResizeStart={(event) => beginPanelResize("console", event)}
                onResizeBy={(delta) => resizePanelBy("console", delta)}
                onReset={() => setBottomPanelHeight(200)}
              />
            )}
            <div
              className="flex min-h-0 shrink-0 flex-col border-t border-[#252D27] bg-[#101310]"
              id="buildos-bottom-panel"
              style={{
                height: bottomPanelOpen ? bottomPanelHeight : 36,
                flexBasis: bottomPanelOpen ? bottomPanelHeight : 36,
              }}
            >
              {/* Dock Tab Header Bar */}
              <div className="flex items-center justify-between gap-1 h-8 px-2 sm:px-3 bg-[#101310] border-b border-zinc-800/80 text-xs shrink-0">
                <div className="flex min-w-0 items-center gap-1 overflow-x-auto">
                  {(showMissionWorkspace
                    ? ([
                        ["problems", `Problems (${Number(Boolean(runError)) + Number(Boolean(saveError))})`],
                        ["console", `Console (${logs.length})`],
                        ["tests", `Tests (${activeMission.tests.length})`],
                      ] as const)
                    : ([
                        ["problems", `Problems (${Number(Boolean(runError)) + Number(Boolean(saveError))})`],
                        ["console", `Console (${logs.length})`],
                        ["terminal", "Terminal"],
                        ["tests", `Tests (${activeMission.tests.length})`],
                        ["build", "Build Output"],
                      ] as const)
                  ).map(([tab, label]) => (
                    <button
                      key={tab}
                      type="button"
                      onClick={() => setActiveConsoleTab(tab)}
                      aria-pressed={activeConsoleTab === tab}
                      className={`shrink-0 px-1.5 sm:px-3 py-1 text-[10px] sm:text-xs font-semibold rounded-t border-b-2 transition-colors ${
                        activeConsoleTab === tab
                          ? "border-green-500 text-green-300 bg-[#101310]"
                          : "border-transparent text-zinc-400 hover:text-zinc-200"
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setBottomPanelOpen((open) => !open)}
                  aria-label={bottomPanelOpen ? "Collapse developer console" : "Expand developer console"}
                  aria-expanded={bottomPanelOpen}
                  aria-controls="buildos-bottom-panel"
                  title={bottomPanelOpen ? "Collapse console (Ctrl+`)" : "Expand console (Ctrl+`)"}
                  className="ml-2 rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                >
                  {bottomPanelOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                </button>
              </div>

              {bottomPanelOpen && (
                <div className="min-h-0 flex-1 overflow-y-auto bg-[#090B0A] p-3">
                  {activeConsoleTab === "problems" && (
                    <div className="space-y-2 text-[11px]">
                      {runError && <p className="rounded border border-rose-900/70 bg-rose-950/30 p-2 text-rose-300">Build/preview: {runError}</p>}
                      {saveError && <p className="rounded border border-rose-900/70 bg-rose-950/30 p-2 text-rose-300">Save: {saveError}</p>}
                      {!runError && !saveError && (
                        <p className="text-zinc-500">No problems detected.</p>
                      )}
                    </div>
                  )}

                  {activeConsoleTab === "console" && (
                    <div className="space-y-1 font-mono text-xs">
                      <div className="mb-2 text-[10px] font-bold uppercase tracking-wider text-zinc-500">$ BuildOS Diagnostic Console</div>
                      {logs.map((log, index) => (
                        <div
                          key={`${index}-${log}`}
                          className={`text-[11px] leading-relaxed ${
                            log.startsWith("Error:") || log.startsWith("Build failed") || log.startsWith("✗")
                              ? "font-semibold text-rose-400"
                              : log.startsWith("✓")
                              ? "text-emerald-400"
                              : log.startsWith("---")
                              ? "font-bold text-green-400"
                              : "text-zinc-300"
                          }`}
                        >
                          {log}
                        </div>
                      ))}
                    </div>
                  )}

                  {!showMissionWorkspace && activeConsoleTab === "terminal" && (
                    <div className="flex h-full min-h-16 flex-col font-mono text-[11px]">
                      <div className="min-h-0 flex-1 overflow-y-auto space-y-0.5 pb-2">
                        {terminalLines.map((line, index) => (
                          <pre
                            key={`${index}-${line}`}
                            className={`whitespace-pre-wrap break-words leading-relaxed ${
                              line.startsWith("$")
                                ? "text-zinc-200"
                                : line.startsWith("Error:") || line.startsWith("Unknown command")
                                ? "text-rose-400"
                                : line.startsWith("✓")
                                ? "text-emerald-400"
                                : line.startsWith("Usage:") || line.startsWith("Cannot")
                                ? "text-amber-300"
                                : "text-zinc-400"
                            }`}
                          >
                            {line}
                          </pre>
                        ))}
                      </div>
                      <div className="flex shrink-0 items-center gap-2 border-t border-zinc-800/80 pt-1.5">
                        <span className="text-emerald-500">$</span>
                        <input
                          value={terminalInput}
                          onChange={(e) => setTerminalInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              void runTerminalCommand(terminalInput);
                              setTerminalInput("");
                            }
                          }}
                          placeholder="type 'help' for commands"
                          aria-label="Integration terminal input"
                          spellCheck={false}
                          autoComplete="off"
                          autoFocus={bottomPanelOpen}
                          className="h-6 w-full bg-transparent text-[11px] text-zinc-200 outline-none placeholder:text-zinc-600"
                        />
                        {terminalBusy && <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-400" />}
                      </div>
                    </div>
                  )}

                  {activeConsoleTab === "tests" && (
                    <div className="space-y-3">
                      <div className="text-xs font-bold uppercase tracking-wider text-zinc-300">
                        Mission criteria · {activeMission.title}
                      </div>
                      <p className="text-[10px] text-zinc-500">Guidance criteria; BuildOS checks code markers and preview state locally.</p>
                      <div className="space-y-1.5">
                        {activeMission.tests.map((test, index) => (
                          <div key={index} className="flex items-center gap-2 rounded border border-zinc-800/80 bg-zinc-900/60 p-2 text-xs text-zinc-300">
                            <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-zinc-500" />
                            <span>{test}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {!showMissionWorkspace && activeConsoleTab === "build" && (
                    <div className="space-y-1 font-mono text-[11px]">
                      {(logs.filter((log) => /build|compil|install|workspace|failed|error|preview/i.test(log)).length
                        ? logs.filter((log) => /build|compil|install|workspace|failed|error|preview/i.test(log))
                        : logs
                      ).map((log, index) => (
                        <div key={`${index}-${log}`} className={/failed|error/i.test(log) ? "text-rose-400" : "text-zinc-300"}>
                          {log}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
              </>
            )}
          </main>

          {isDesktop && showNovaPanel && (
            <PanelResizeHandle
              orientation="vertical"
              label="Resize Nova mentor panel"
              reverseKeyboard
              value={displayedNovaPanelWidth}
              min={280}
              max={maxNovaPanelWidth}
              onResizeStart={(event) => beginPanelResize("nova", event)}
              onResizeBy={(delta) => resizePanelBy("nova", delta)}
              onReset={() => setNovaPanelWidth(300)}
            />
          )}

          {/* ==================== 4. RIGHT NOVA AI COACH SIDEBAR ==================== */}
          {showNovaPanel && (
            <aside
              id="buildos-nova"
              className="absolute inset-y-0 right-0 z-20 flex w-[min(90vw,480px)] min-h-0 shrink-0 flex-col overflow-hidden border-l border-[#252D27] bg-[#101310] shadow-2xl lg:relative lg:inset-auto lg:z-auto lg:w-auto lg:shadow-none"
              style={isDesktop ? { width: displayedNovaPanelWidth, flexBasis: displayedNovaPanelWidth } : undefined}
            >
              {/* Nova chat header */}
              <div className="shrink-0 border-b border-zinc-800/80 bg-[#151A16]">
                <div className="flex items-center justify-between gap-2 px-3 py-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <Sparkles className="h-4 w-4 text-green-400" />
                    <span className="truncate font-semibold text-sm text-zinc-100">Nova</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMobileNovaPanelOpen(false)}
                    aria-label="Close Nova chat"
                    className="rounded p-1 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200 lg:hidden"
                  >
                    <PanelRightClose className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div className="order-3 shrink-0 border-t border-zinc-800/80 bg-[#101310] p-2.5">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendNovaMessage();
                  }}
                  className="flex items-end gap-2"
                >
                  <textarea
                    rows={2}
                    value={novaInput}
                    disabled={novaLoading || !novaConversationReady}
                    onChange={(e) => setNovaInput(e.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        event.currentTarget.form?.requestSubmit();
                      }
                    }}
                    aria-label="Message Nova"
                    placeholder="Ask Nova to explain, build, or debug..."
                    className="min-h-10 max-h-28 flex-1 resize-y overflow-y-auto rounded-md border border-zinc-700 bg-[#090B0A] px-3 py-2 text-xs leading-relaxed text-zinc-200 placeholder-zinc-500 outline-none transition-colors focus:border-emerald-600/80 focus:ring-1 focus:ring-emerald-700/40 disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!novaInput.trim() || novaLoading || !novaConversationReady}
                    aria-label={!novaConversationReady ? "Loading conversation" : novaLoading ? "Nova is responding" : "Send message"}
                    className="mb-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-emerald-500 text-zinc-950 transition-colors hover:bg-emerald-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-400 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {novaLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                  </button>
                </form>

              </div>

              {/* Independently scrolling conversation */}
              <div
                ref={chatScrollRef}
                onScroll={(event) => {
                  const container = event.currentTarget;
                  shouldAutoScrollChatRef.current =
                    container.scrollHeight - container.scrollTop - container.clientHeight < 96;
                }}
                aria-label="Nova conversation"
                aria-live="polite"
                className="order-2 min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain bg-[#090B0A] p-3"
              >
                {displayedNovaMessages.map((msg, i) => {
                  const proposals = msg.role === "assistant" ? parseNovaProposals(msg.content, i) : [];
                  return (
                    <div key={i} className={`flex flex-col gap-2 ${msg.role === "user" ? "items-end" : "items-stretch"}`}>
                      <div
                        className={`p-2.5 rounded-lg text-xs leading-relaxed ${
                          msg.role === "user"
                            ? "ml-8 max-w-[90%] border border-emerald-800/60 bg-emerald-950/50 text-emerald-50"
                            : "w-full border border-zinc-800/80 bg-[#121613] text-zinc-200"
                        }`}
                      >
                        <NovaMessageContent content={msg.content} omitCodeBlocks={proposals.length > 0} />
                      </div>

                      {msg.role === "assistant" && msg.deliveryStatus === "failed" && msg.linkedClientMessageId && (
                        <div className="flex items-center justify-between gap-2 rounded-md border border-rose-800/50 bg-rose-950/30 px-2.5 py-1.5 text-[11px] text-rose-200">
                          <span>Nova&apos;s AI provider was unavailable, so this reply is a local fallback. You can retry to get a full answer.</span>
                          <button
                            type="button"
                            onClick={() => retryNovaMessage(msg.linkedClientMessageId!)}
                            disabled={novaLoading}
                            className="shrink-0 rounded border border-rose-700/60 bg-rose-900/40 px-2 py-1 font-medium text-rose-100 transition-colors hover:bg-rose-800/60 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            Retry
                          </button>
                        </div>
                      )}

                      {proposals.map((prop) => {
                        return (
                          <CodeProposal
                            key={prop.id}
                            filePath={prop.filePath}
                            code={prop.code}
                            baseContent={proposalBases[prop.id]}
                            baseError={proposalBaseErrors[prop.id]}
                            status={proposalStatuses[prop.id] || "pending"}
                            applying={applyingProposal === prop.id}
                            onApply={() => applyNovaProposal(prop)}
                            onReject={() => rejectNovaProposal(prop.filePath, prop.id)}
                            onRequestRevision={() => {
                              rejectNovaProposal(prop.filePath, prop.id);
                              void sendNovaMessage(
                                `Please revise the proposal for ${prop.filePath}. Keep the change focused and explain what you changed.`,
                                "BUILD"
                              );
                            }}
                          />
                        );
                      })}
                    </div>
                  );
                })}
                {novaLoading && (
                  <div className="flex items-center gap-2 rounded-md border border-zinc-800/80 bg-[#121613] p-2.5 text-xs text-zinc-400">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-green-400" />
                    <span>Nova is thinking...</span>
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      )}
    </div>
  );
}

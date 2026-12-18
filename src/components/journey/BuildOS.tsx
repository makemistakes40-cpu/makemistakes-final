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
  Trash2,
  AlertTriangle,
  Lock,
  Send,
  Sparkles,
  PanelLeftClose,
  PanelRightClose,
} from "lucide-react";
import BrandLogo from "@/components/ui/BrandLogo";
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
import type {
  ImplementationStepStatus,
  NovaAttachedPdfDocumentEvidence,
  NovaImplementationPlan,
  NovaImplementationStep,
  NovaStepEvidenceType,
} from "@/lib/nova/implementationPlan";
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

interface JourneyPhaseSnapshot {
  design?: {
    productGoal?: string;
    selectedUsers?: string[];
    designDecisions?: string;
  };
  plan?: {
    risksText?: string;
  };
}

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
  journeyPhases: JourneyPhaseSnapshot | null;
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

function stripSelectedMissionContext(message: string): string {
  return message.replace(/^<BUILDOS_SELECTED_MISSION>\r?\n[\s\S]*?\r?\n<\/BUILDOS_SELECTED_MISSION>\s*/i, "");
}

function buildDeterministicBuildOSWelcome(
  productName: string,
  plan: NovaImplementationPlan,
  selectedStep?: NovaImplementationStep
): string {
  const firstStep = selectedStep || plan.steps[0];
  const lines = [
    `Welcome to BuildOS for **${productName}**!`,
    "",
    `Your ${plan.steps.length}-mission build roadmap is loaded from your saved Discover, Research, Design, and Plan phases.`,
  ];
  if (plan.objective) {
    lines.push("", `**Objective:** ${plan.objective}`);
  }
  if (firstStep) {
    lines.push(
      "",
      `**Next Mission:** ${firstStep.title}${firstStep.phase ? ` (${firstStep.phase})` : ""}`,
      firstStep.technicalObjective || firstStep.explanation || ""
    );
  }
  lines.push(
    "",
    "Review the mission details in the workspace, complete the work in your IDE, and submit evidence for review. Use the chat below whenever you need help — shortcut buttons above use saved plan details at **0 AI credits**."
  );
  return lines.filter((line, idx, arr) => !(line === "" && arr[idx - 1] === "")).join("\n");
}

function buildLocalMissionHelpMessage(
  step: NovaImplementationStep,
  kind: "explain" | "next_actions" | "criteria",
  status: string
): string {
  if (status === "blocked") {
    const deps = step.dependsOn?.length ? step.dependsOn.join(", ") : "earlier missions";
    return `**${step.title}** is currently blocked. Complete ${deps} first before starting this mission.`;
  }
  if (kind === "explain") {
    return [
      `### ${step.title}`,
      step.technicalObjective ? `**Objective:** ${step.technicalObjective}` : "",
      step.explanation ? `**Why this matters:** ${step.explanation}` : "",
      step.role ? `**Role:** ${step.role}` : "",
    ]
      .filter(Boolean)
      .join("\n\n");
  }
  if (kind === "next_actions") {
    const actions = step.proposedChanges.length
      ? step.proposedChanges.map((item, i) => `${i + 1}. ${item}`).join("\n")
      : step.validationMethod || "Review the mission objective and relevant files.";
    const files = step.relevantFiles.length
      ? `\n\n**Relevant files:** ${step.relevantFiles.map((f) => `\`${f}\``).join(", ")}`
      : "";
    return `### Next Actions — ${step.title}\n\n${actions}${files}`;
  }
  const criteria = step.acceptanceCriteria.length
    ? step.acceptanceCriteria.map((c) => `- ${c}`).join("\n")
    : "No specific criteria recorded.";
  const deliverables = step.deliverables?.length
    ? `\n\n**Deliverables:** ${step.deliverables.join(", ")}`
    : "";
  const method = step.validationMethod ? `\n\n**Validation:** ${step.validationMethod}` : "";
  return `### Review Criteria — ${step.title}\n\n${criteria}${deliverables}${method}`;
}

function inferNovaMode(message: string): NovaMode {
  if (/\b(debug|error|exception|bug|crash|not working|fix this)\b/i.test(message)) return "DEBUG";
  if (/\b(review|verify|validate|check my|test my|audit)\b/i.test(message)) return "VERIFY";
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

type Props = {
  problemId: string;
  productName?: string;
  problemData?: ProblemData | null;
  onReadyChange?: (ready: boolean) => void;
  onBackToJourney?: () => void;
  onComplete?: () => void;
  onGoToJourneyStep?: (step: number, reason: string) => void;
  userId?: string;
  initialJourneyData?: { phases?: Record<string, unknown> } | null;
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

export default function BuildOS({ problemId, productName: propName, problemData, onReadyChange, onComplete, onGoToJourneyStep, userId: propUserId, initialJourneyData }: Props) {
  const userId = useMemo(() => propUserId || getJourneyUserId(), [propUserId]);
  const workspace = useMemo(() => deriveBuildWorkspace(problemData), [problemData]);
  const isDesktop = useSyncExternalStore(subscribeToDesktopViewport, getDesktopViewportSnapshot, () => false);
  const viewportWidth = useSyncExternalStore(subscribeToViewportWidth, getViewportWidth, () => 0);
  const productName = propName || workspace.productName;

  // Entire Previous Journey Context (Phases 1 - 4)
  const [journeyPhases, setJourneyPhases] = useState<JourneyPhaseSnapshot | null>(null);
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

  // Active step / mission state
  const [activeMissionIndex, setActiveMissionIndex] = useState(0);

  // UI Panels State
  const [mobileExplorerOpen, setMobileExplorerOpen] = useState(false);
  const [mobileNovaPanelOpen, setMobileNovaPanelOpen] = useState(false);
  const showExplorer = isDesktop || mobileExplorerOpen;
  const showNovaPanel = isDesktop || mobileNovaPanelOpen;
  const [explorerWidth, setExplorerWidth] = useState(280);
  const [novaPanelWidth, setNovaPanelWidth] = useState(340);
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
    explorerWidth,
    layoutKey,
    loadedLayoutKey,
    novaPanelWidth,
  ]);

  const resizePanelBy = useCallback((panel: "explorer" | "nova", delta: number) => {
    if (panel === "explorer") {
      const availableWidth = workspaceLayoutRef.current?.clientWidth ?? window.innerWidth;
      const maxWidth = Math.max(
        260,
        Math.min(290, availableWidth - 400 - (showNovaPanel ? 320 : 0) - 12)
      );
      setExplorerWidth(Math.min(maxWidth, Math.max(260, displayedExplorerWidth + delta)));
      return;
    }

    const availableWidth = workspaceLayoutRef.current?.clientWidth ?? window.innerWidth;
    const maxWidth = Math.max(
      320,
      Math.min(360, availableWidth - 400 - (showExplorer ? displayedExplorerWidth : 0) - 12)
    );
    setNovaPanelWidth(Math.min(maxWidth, Math.max(320, displayedNovaPanelWidth + delta)));
  }, [displayedExplorerWidth, displayedNovaPanelWidth, showExplorer, showNovaPanel]);

  const beginPanelResize = useCallback((
    panel: "explorer" | "nova",
    event: React.PointerEvent<HTMLDivElement>
  ) => {
    event.preventDefault();
    resizeCleanupRef.current?.();

    const startX = event.clientX;
    const startExplorerWidth = displayedExplorerWidth;
    const startNovaWidth = displayedNovaPanelWidth;
    const previousCursor = document.body.style.cursor;
    const previousUserSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    const move = (moveEvent: PointerEvent) => {
      if (panel === "explorer") {
        const availableWidth = workspaceLayoutRef.current?.clientWidth ?? window.innerWidth;
        const maxWidth = Math.max(
          260,
          Math.min(480, availableWidth - 320 - (showNovaPanel ? 280 : 0) - 12)
        );
        setExplorerWidth(Math.min(maxWidth, Math.max(260, startExplorerWidth + moveEvent.clientX - startX)));
      } else {
        const availableWidth = workspaceLayoutRef.current?.clientWidth ?? window.innerWidth;
        const maxWidth = Math.max(
          280,
          Math.min(480, availableWidth - 320 - (showExplorer ? displayedExplorerWidth : 0) - 12)
        );
        setNovaPanelWidth(Math.min(maxWidth, Math.max(280, startNovaWidth + startX - moveEvent.clientX)));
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
    displayedExplorerWidth,
    displayedNovaPanelWidth,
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
  const [focusedTask, setFocusedTask] = useState<{ stepId: string; taskIndex: number } | null>(null);
  const [completedTasksByStep, setCompletedTasksByStep] = useState<Record<string, number[]>>(() => {
    if (typeof window === "undefined") return {};
    try {
      const raw = window.localStorage.getItem(`buildos_completed_tasks_${problemId}`);
      return raw ? (JSON.parse(raw) as Record<string, number[]>) : {};
    } catch {
      return {};
    }
  });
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
          const prepData = (await prepResponse.json().catch(() => null)) as { state?: unknown; error?: unknown } | null;
          if (prepData?.state === "failed") {
            prepFailedMessage = sanitizeInitializationError(
              prepData.error ||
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
          const prepPostData = (await prepPostRes.json().catch(() => null)) as { ok?: unknown; error?: unknown } | null;
          if (!prepPostRes.ok || !prepPostData?.ok) {
            const errMsg = sanitizeInitializationError(
              prepPostData?.error ||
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
        } else if (!storedWelcome && !restoredMessages.some((message: { role: string; content: string }) =>
          message.role === "assistant" && /^Welcome to BuildOS\b/i.test(message.content.trim())
        )) {
          const firstStep = selectedPlan.steps.find((s) => s.id === selectedPlan.currentStepId) || selectedPlan.steps[0];
          restoredMessages.unshift({
            role: "assistant",
            content: buildDeterministicBuildOSWelcome(productName, selectedPlan, firstStep),
          });
        }
        setNovaMessages(restoredMessages);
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
      const pid = problemId || problemData?.problemId || (problemData as { id?: string } | null | undefined)?.id;
      if (!pid) {
        if (isMounted) {
          setJourneyPhases(null);
          setJourneyContextAuthoritative(false);
        }
        return;
      }

      // 0. Reuse authoritative phases prefetched by the parent journey page when present.
      if (initialJourneyData?.phases && typeof initialJourneyData.phases === "object") {
        if (isMounted) {
          setJourneyPhases(initialJourneyData.phases as JourneyPhaseSnapshot);
          setJourneyContextAuthoritative(true);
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
      }
    }

    loadJourneyContext();
    return () => {
      isMounted = false;
    };
  }, [problemId, problemData?.problemId, propUserId, userId, initialJourneyData]);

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
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Save failed";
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
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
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
    return true;
  }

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
    setTree(data.tree || []);
    const treeFiles = flattenFiles(data.tree || []);
    const next = treeFiles[0];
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
    } catch (err: unknown) {
      pushLog(err instanceof Error ? err.message : "Create folder failed");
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
      setActivePath(cleanNew);
      pushLog(`Renamed ${activePath} → ${cleanNew}`);
    } catch (err: unknown) {
      pushLog(err instanceof Error ? err.message : "Rename failed");
    }
  };

  const persistBuildPhaseCompleted = useCallback(
    async (completedMissions: number, totalMissions: number) => {
      try {
        const effectiveUid = propUserId || userId || getJourneyUserId();
        await fetch("/api/journey/user-data", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: effectiveUid,
            problemId,
            phase: "build",
            data: {
              status: "completed",
              completed: true,
              completedMissions,
              totalMissions,
            },
          }),
        });
      } catch (err) {
        console.warn("[BuildOS] Could not persist Build phase completion:", err);
      }
    },
    [problemId, propUserId, userId]
  );

  const runStepReview = useCallback(
    async (stepId: string) => {
      if (!activeNovaConversationId) {
        setSubmissionError("Nova's conversation is not ready yet. Try again in a moment.");
        return;
      }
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
          const updatedPlan = data.implementationPlan as NovaImplementationPlan;
          setImplementationPlan(updatedPlan);
          let nextStepId = updatedPlan.currentStepId || stepId;
          const progress = await fetchAuthoritativeProgress(problemId);
          if (progress.activeMissionId) {
            nextStepId = progress.activeMissionId;
          }
          setActivePlanStepId(nextStepId);

          const totalCount = updatedPlan.steps.length;
          const completedCount = updatedPlan.steps.filter((s) => s.status === "completed").length;
          const nextStep = updatedPlan.steps.find((s) => s.id === nextStepId);

          if (totalCount > 0 && completedCount === totalCount) {
            void persistBuildPhaseCompleted(completedCount, totalCount);
            shouldAutoScrollChatRef.current = true;
            setNovaMessages((prev) => [
              ...prev,
              {
                role: "assistant",
                content: `### All Missions Approved (${completedCount}/${totalCount})\n\nYou have completed every mission in BuildOS. Click **Continue** in the top-right header to move to **Push to GitHub**.`,
              },
            ]);
          } else if (nextStep && nextStepId !== stepId) {
            shouldAutoScrollChatRef.current = true;
            setNovaMessages((prev) => [
              ...prev,
              {
                role: "assistant",
                content: `### Mission Approved (${completedCount}/${totalCount})\n\nMoving to your next mission: **${nextStep.title}**.`,
              },
            ]);
          }
        } else if (data.reviewStatus) {
          // Non-approving verdicts update the step's evidence status/feedback directly
          // and post the deterministic review feedback locally without spending AI credits.
          const reviewStatus = data.reviewStatus as NovaImplementationStep["evidence"] extends infer E
            ? E extends { reviewStatus?: infer S }
              ? S
              : never
            : never;
          const feedbackText = typeof data.feedback === "string" ? data.feedback : "Review completed — additional evidence is needed.";
          setImplementationPlan((prev) =>
            prev
              ? {
                  ...prev,
                  steps: prev.steps.map((s) =>
                    s.id === stepId && s.evidence
                      ? { ...s, evidence: { ...s.evidence, reviewStatus, feedback: feedbackText } }
                      : s
                  ),
                }
              : prev
          );
          const missingList = Array.isArray(data.missingCriteria) && data.missingCriteria.length > 0
            ? `\n\n**Missing criteria:**\n${data.missingCriteria.map((c: string) => `- ${c}`).join("\n")}`
            : "";
          shouldAutoScrollChatRef.current = true;
          setNovaMessages((prev) => [
            ...prev,
            { role: "assistant", content: `### Review Feedback\n\n${feedbackText}${missingList}` },
          ]);
        }
      } catch (error) {
        setSubmissionError(error instanceof Error ? error.message : "Could not review evidence. Check your connection and try again.");
      } finally {
        setReviewingStepId(null);
      }
    },
    [activeNovaConversationId, problemId, persistBuildPhaseCompleted]
  );

  const handleSubmitStepEvidence = async (
    stepId: string,
    evidence: {
      type: NovaStepEvidenceType;
      value: string;
      attachedPdfs?: NovaAttachedPdfDocumentEvidence[];
    }
  ) => {
    if (submittingStepId || reviewingStepId) return;
    if (!activeNovaConversationId) {
      setSubmissionError("Nova's conversation is not ready yet. Try again in a moment.");
      return;
    }
    setSubmissionError(null);
    setSubmittingStepId(stepId);
    let submittedOk = false;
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
          ...(evidence.attachedPdfs?.length ? { attachedPdfs: evidence.attachedPdfs } : {}),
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
      submittedOk = true;
    } catch (error) {
      setSubmissionError(error instanceof Error ? error.message : "Could not submit evidence. Check your connection and try again.");
    } finally {
      setSubmittingStepId(null);
    }

    if (submittedOk) {
      await runStepReview(stepId);
    }
  };

  const handleReviewStep = async (stepId: string) => {
    if (reviewingStepId || submittingStepId) return;
    setSubmissionError(null);
    await runStepReview(stepId);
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
          message: userMsg.content,
          conversationId: activeNovaConversationId,
          clientMessageId,
          context: {
            problemId,
            activeTaskId: implementationPlan ? undefined : activeMission.id,
            activeFile: activePath,
            activePlanStepId: missionContext?.id || currentImplementationStep?.id || activePlanStepId,
            mentorMode: resolvedMode,
            execution: {
              saveError,
              logs: logs.slice(-16),
            },
          },
        }),
      });

      let data: {
        ok?: boolean;
        message?: string;
        conversationId?: string;
        implementationPlan?: unknown;
        deliveryStatus?: string;
        error?: string;
      } | null = null;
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
        const responseMessage = String(data.message);
        setNovaMessages((prev) => [...prev, {
          role: "assistant",
          content: responseMessage,
          deliveryStatus: data.deliveryStatus === "failed" ? "failed" : "ok",
          linkedClientMessageId: data.deliveryStatus === "failed" ? clientMessageId : undefined,
        }]);
        const proposals = parseNovaProposals(responseMessage, novaMessages.length + 1);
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

  const toggleTaskComplete = useCallback(
    (stepId: string, taskIndex: number) => {
      setCompletedTasksByStep((prev) => {
        const existing = prev[stepId] || [];
        const nextForStep = existing.includes(taskIndex)
          ? existing.filter((idx) => idx !== taskIndex)
          : [...existing, taskIndex];
        const next = { ...prev, [stepId]: nextForStep };
        if (typeof window !== "undefined") {
          try {
            window.localStorage.setItem(`buildos_completed_tasks_${problemId}`, JSON.stringify(next));
          } catch {
            // ignore storage errors
          }
        }
        return next;
      });
    },
    [problemId]
  );

  const selectPlanTask = useCallback(
    (step: NovaImplementationStep, taskIndex: number) => {
      setFocusedTask({ stepId: step.id, taskIndex });
      selectPlanStep(step);
    },
    [selectPlanStep]
  );

  const askNovaBeginnerExplanation = (promptText: string, step: NovaImplementationStep) => {
    if (!isDesktop) {
      setMobileNovaPanelOpen(true);
      setMobileExplorerOpen(false);
    }
    void sendNovaMessage(promptText, "UNDERSTAND", undefined, step);
  };

  const askNovaAboutStep = useCallback((
    step: NovaImplementationStep,
    kind: "explain" | "next_actions" | "criteria"
  ) => {
    if (!isDesktop) {
      setMobileNovaPanelOpen(true);
      setMobileExplorerOpen(false);
    }
    const status = implementationPlan ? getMissionStatus(implementationPlan, step) : "upcoming";
    shouldAutoScrollChatRef.current = true;
    setNovaMessages((prev) => [
      ...prev,
      { role: "assistant", content: buildLocalMissionHelpMessage(step, kind, status) },
    ]);
  }, [isDesktop, implementationPlan]);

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
      const data = (await res.json().catch(() => null)) as { ok?: unknown; error?: unknown } | null;
      if (!res.ok || !data?.ok) {
        const errMsg = sanitizeInitializationError(
          data?.error ||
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

  useEffect(() => {
    const handleWorkspaceShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
        event.preventDefault();
        if (dirty) void saveFile();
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
            className="inline-flex shrink-0 items-center justify-center rounded-lg px-1 py-0.5 transition-colors hover:bg-zinc-100"
          >
            <BrandLogo size="sm" showWordmark={false} />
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
          {onComplete && (() => {
            const totalPlanMissions = implementationPlan?.steps?.length ?? 0;
            const completedPlanMissions =
              implementationPlan?.steps?.filter((step) => step.status === "completed").length ?? 0;
            const allMissionsCompleted =
              planInitializationState === "ready" &&
              totalPlanMissions > 0 &&
              completedPlanMissions === totalPlanMissions;

            return (
              <button
                type="button"
                disabled={!allMissionsCompleted}
                onClick={() => {
                  if (!allMissionsCompleted) return;
                  void persistBuildPhaseCompleted(completedPlanMissions, totalPlanMissions);
                  onComplete();
                }}
                title={
                  allMissionsCompleted
                    ? "All missions approved — continue to Push to GitHub"
                    : `Complete and approve all missions (${completedPlanMissions}/${totalPlanMissions}) to unlock Continue`
                }
                aria-label={
                  allMissionsCompleted
                    ? "Continue to the next journey phase"
                    : `Complete all BuildOS missions to continue (${completedPlanMissions} of ${totalPlanMissions} completed)`
                }
                className={`inline-flex items-center gap-1.5 rounded px-2 py-1.5 text-[11px] font-medium transition-colors sm:px-2.5 ${
                  allMissionsCompleted
                    ? "border border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                    : "border border-zinc-200 bg-zinc-100 text-zinc-400 cursor-not-allowed"
                }`}
              >
                {!allMissionsCompleted && <Lock className="h-3 w-3 shrink-0" />}
                <span className="hidden min-[480px]:inline">
                  {allMissionsCompleted
                    ? "Continue"
                    : `Continue (${completedPlanMissions}/${totalPlanMissions})`}
                </span>
                <span className="min-[480px]:hidden">{allMissionsCompleted ? "→" : `${completedPlanMissions}/${totalPlanMissions}`}</span>
              </button>
            );
          })()}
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
                  onSelectStep={(step) => {
                    setFocusedTask(null);
                    selectPlanStep(step);
                  }}
                  onSelectTask={selectPlanTask}
                  completedTasksByStep={completedTasksByStep}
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
                problemId={problemId}
                productName={productName}
                evidence={currentImplementationStep.evidence}
                focusedTaskIndex={
                  focusedTask?.stepId === currentImplementationStep.id ? focusedTask.taskIndex : null
                }
                completedTasks={completedTasksByStep[currentImplementationStep.id] || []}
                onToggleTaskComplete={toggleTaskComplete}
                onAskNovaExplain={askNovaBeginnerExplanation}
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
                    <button type="button" onClick={() => askNovaAboutStep(currentImplementationStep, "explain")} className="rounded-full border border-zinc-200 bg-white px-2.5 py-1.5 text-[9px] text-zinc-700 hover:border-emerald-300 hover:text-emerald-800">Explain it</button>
                    <button type="button" onClick={() => askNovaAboutStep(currentImplementationStep, "next_actions")} className="rounded-full border border-zinc-200 bg-white px-2.5 py-1.5 text-[9px] text-zinc-700 hover:border-emerald-300 hover:text-emerald-800">Next actions</button>
                    <button type="button" onClick={() => askNovaAboutStep(currentImplementationStep, "criteria")} className="rounded-full border border-zinc-200 bg-white px-2.5 py-1.5 text-[9px] text-zinc-700 hover:border-emerald-300 hover:text-emerald-800">Review criteria</button>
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

    </div>
  );
}

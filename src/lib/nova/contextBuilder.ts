import { getDb } from "@/lib/mongodb";
import { redactSecrets } from "@/lib/security/secretRedaction";
import { deriveBuildWorkspace, type BuildMission } from "@/lib/buildWorkspace";
import type { ProblemData } from "@/lib/problemContent";
import type { AuthenticatedIdentity } from "@/lib/security/sessionIdentity";
import { requireOwnedWorkspace } from "@/lib/security/workspaceOwnership";
import {
  listWorkspaceTreeBounded,
  readWorkspaceTextFile,
  type WorkspaceFileNode,
} from "@/lib/buildos/files";
import { workspaceDir } from "@/lib/buildos/paths";
import { getNovaProjectActivity, type NovaActivity } from "./activity";
import { deriveLearningSummary, getOrCreateLearningRecord } from "./learning";
import {
  deriveProjectTaskProgress,
  persistedJourneyScope,
  readPersistedJourneyPhase,
} from "./projectProgress";
import {
  inferWorkspaceTopics,
  limitWorkspaceContext,
  redactWorkspaceSecrets,
  resolveWorkspaceImports,
  selectRelevantWorkspacePaths,
  summarizeImplementationEvidence,
  summarizeWorkspacePackages,
  summarizeWorkspaceStructure,
  wrapUntrustedWorkspaceFile,
} from "./workspaceIntelligence";

const MAX_FILE_COUNT = 3;
const MAX_RELATED_FILE_COUNT = 2;
const MAX_FILE_CHARS = 3_500;
const MAX_SOURCE_CONTEXT_CHARS = 6_000;
const MAX_CONTEXT_PATH_CHARS = 1_500;
const MAX_CONTEXT_CHARS = 14_000;

type RequestMode = "code_explanation" | "feature_implementation" | "debugging" | "project_question";

export type NovaContextInput = {
  problemId: string;
  question: string;
  mentorMode: string;
  activeFile?: string;
  activeTaskId?: number;
  execution?: unknown;
};

export type NovaProjectContext = {
  problem: ProblemData;
  workspace: ReturnType<typeof deriveBuildWorkspace>;
  activeMission: BuildMission | null;
  mode: RequestMode;
  roadmap: string;
  sourceFiles: Array<{ path: string; content: string }>;
  filePaths: string[];
  dependencies: string[];
  architectureFiles: string[];
  journey: Record<string, unknown> | null;
  recentActivity: NovaActivity[];
  execution: string;
  prompt: string;
};

function flattenTree(nodes: WorkspaceFileNode[], result: string[] = []): string[] {
  for (const node of nodes) {
    if (node.type === "file") result.push(node.path);
    else flattenTree(node.children, result);
  }
  return result;
}

function detectRequestMode(question: string, mentorMode: string): RequestMode {
  const q = question.toLowerCase();
  if (mentorMode === "DEBUG" || /\b(error|exception|crash|broken|fail(?:ed|ure)?|stack trace|debug|not working)\b/.test(q)) {
    return "debugging";
  }
  if (/\b(project|product|purpose|users|requirements|roadmap|phase|progress|architecture|tech stack|what are we building)\b/.test(q)) {
    return "project_question";
  }
  if (/\b(explain|what does|what is|how does|walk me through|understand)\b/.test(q)) {
    return "code_explanation";
  }
  return "feature_implementation";
}

function safeText(value: unknown, limit = 1_200): string {
  if (typeof value !== "string") return "";
  return redactSecrets(value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim().slice(0, limit));
}

function isSafeContextPath(filePath: string): boolean {
  return !/(^|\/)(?:\.env(?:[._-]|$)|secrets?(?:[._/-]|$)|credentials?(?:[._/-]|$)|private[-_]?keys?(?:[._/-]|$)|service[-_]?accounts?(?:[._/-]|$))/i.test(filePath);
}

function safeProjectValue(value: unknown, depth = 0): unknown {
  if (depth > 4 || value === null || typeof value === "boolean" || typeof value === "number") return value;
  if (typeof value === "string") return safeText(value, 800);
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => safeProjectValue(item, depth + 1));
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([key]) => !/(?:token|secret|password|credential|private.?key|env(?:ironment)?.?variable)/i.test(key))
        .slice(0, 30)
        .map(([key, item]) => [safeText(key, 80), safeProjectValue(item, depth + 1)])
    );
  }
  return undefined;
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function readBoundedFile(
  root: string,
  filePath: string,
  maxCharacters = MAX_FILE_CHARS
): { content: string; unavailable: boolean } {
  try {
    return {
      content: redactWorkspaceSecrets(
        readWorkspaceTextFile(root, filePath, maxCharacters * 4).slice(0, maxCharacters)
      ),
      unavailable: false,
    };
  } catch (error) {
    if (error instanceof Error) return { content: "", unavailable: true };
    throw error;
  }
}

function describeProgress(
  missions: BuildMission[],
  progress: ReturnType<typeof deriveProjectTaskProgress>,
  journeyPhase: ReturnType<typeof readPersistedJourneyPhase>
): string {
  const taskById = new Map(missions.map((mission) => [mission.id, mission]));
  const active = progress.tasks.find((task) => task.id === progress.activeTaskId);
  const next = progress.tasks.find((task) => task.id === progress.nextTaskId);
  const tasks = progress.tasks.map((task) => {
    const mission = taskById.get(task.id);
    const dependencies = (mission?.dependsOn || []).join(", ");
    const note = task.dependencyIssue
      ? "invalid dependency reference"
      : task.blockingTaskIds.length
        ? `waiting for task ${task.blockingTaskIds.join(", ")}`
        : task.status === "blocked"
          ? "latest persisted run outcome is unresolved"
          : "";
    return `- Task ${task.id}: ${safeText(task.title, 250)} [${task.status}]${dependencies ? `; depends on ${dependencies}` : ""}${note ? `; ${note}` : ""}`;
  }).join("\n");

  return [
    `Persisted project journey phase: ${journeyPhase.phase || "unknown"}${journeyPhase.step ? ` (step ${journeyPhase.step})` : ""}${journeyPhase.reason ? ` — ${journeyPhase.reason}` : ""}.`,
    `Active BuildOS task: ${active ? `${active.title} (task ${active.id}/${missions.length})` : "not recorded"}.`,
    `Next valid task by authored roadmap order and recorded dependencies: ${next ? `${next.title} (task ${next.id})` : "none; no eligible pending task is recorded"}.`,
    `Task status is based on server-validated completion events, persisted task selection, and recorded run outcomes; chat history is not evidence.`,
    `Authored task progress:\n${tasks || "No authored BuildOS tasks are available."}`,
  ].join("\n");
}

function summarizeActivity(events: NovaActivity[]): string {
  return events
    .slice(0, 12)
    .map((event) => {
      const date = event.at instanceof Date ? event.at.toISOString() : String(event.at);
      const details = event.details ? ` ${JSON.stringify(event.details).slice(0, 500)}` : "";
      return `- ${date}: ${event.type}${event.filePath ? ` ${event.filePath}` : ""}${event.summary ? ` — ${safeText(event.summary, 300)}` : ""}${details}`;
    })
    .join("\n");
}

function summarizeExecution(input: unknown, recent: NovaActivity[]): string {
  const value = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const lines: string[] = [];

  const runtimeState = safeText(value.runtimeState, 80);
  const previewError = safeText(value.previewError, 1_000);
  const saveError = safeText(value.saveError, 500);
  if (runtimeState || previewError || saveError) {
    lines.push(
      `Current browser-observed runtime state: ${runtimeState || "not supplied"}.`,
      `Current preview error: ${previewError || "none supplied"}.`,
      `Current save error: ${saveError || "none supplied"}.`
    );
  }

  if (Array.isArray(value.validationResult) && value.validationResult.length) {
    lines.push(`Current local validation: ${value.validationResult.slice(0, 8).map((item) => safeText(item, 300)).filter(Boolean).join("; ") || "passed or no failures reported"}.`);
  }

  const v = value.validation;
  if (typeof v === "string" && v.trim()) {
    lines.push(`Server-side static validation (recorded):\n${safeText(v, 2_500)}`);
  } else if (v && typeof v === "object") {
    const summary = v as Record<string, unknown>;
    const counts = summary.counts && typeof summary.counts === "object" ? summary.counts as Record<string, unknown> : {};
    const countLine = ["passed", "failed", "blocked", "skipped", "notExecuted"]
      .map((key) => `${key}: ${counts[key] ?? 0}`)
      .join(", ");
    lines.push(`Server-side static validation (recorded): ${countLine}.`);
    if (Array.isArray(summary.checks)) {
      const detail = (summary.checks as Array<Record<string, unknown>>).slice(0, 8)
        .map((check) => `${safeText(check.label, 80)}: ${safeText(check.status, 40)}`)
        .join("; ");
      if (detail) lines.push(`Validation checks: ${detail}`);
    }
  }

  const logs = Array.isArray(value.logs)
    ? value.logs.slice(-16).map((line) => safeText(line, 400)).filter(Boolean)
    : [];
  if (logs.length) lines.push(`Recent browser console/build output (client observation, not server-verified):\n${logs.join("\n")}`);

  const executionEvents = recent.filter((event) =>
    ["build_failed", "preview_ready", "runtime_error", "validation_run"].includes(event.type)
  );
  if (executionEvents.length) lines.push(`Persisted server/runtime outcomes:\n${summarizeActivity(executionEvents)}`);

  return lines.join("\n");
}

function actualJourneySummary(doc: Record<string, unknown> | null): Record<string, unknown> | null {
  if (!doc) return null;
  const phases = objectRecord(doc.phases);
  const design = objectRecord(phases.design);
  const plan = objectRecord(phases.plan);
  const deploy = objectRecord(phases.deploy);
  const discover = objectRecord(phases.discover);
  const research = objectRecord(phases.research);
  const designSketches = Array.isArray(design.sketches)
    ? design.sketches.slice(0, 12).map((sketch: unknown) => {
        const item = objectRecord(sketch);
        return {
          screenName: safeText(item.screenName, 160),
          notes: safeText(item.notes, 600),
          hasUploadedImage: Boolean(item.imageUrl),
        };
      })
    : [];
  const persistedPhase = readPersistedJourneyPhase(doc);
  return {
    currentPhase: persistedPhase.step,
    currentPhaseName: persistedPhase.phase,
    status: safeText(doc.status, 80) || "in_progress",
    discover: {
      completed: Boolean(discover.completed),
      score: typeof discover.score === "number" ? discover.score : null,
      quizAnswers: safeProjectValue(
        discover.quizAnswers && typeof discover.quizAnswers === "object" ? discover.quizAnswers : {}
      ),
    },
    research: {
      sources: safeProjectValue(Array.isArray(research.sources) ? research.sources.slice(0, 12) : []),
      answers: safeProjectValue(research.answers && typeof research.answers === "object" ? research.answers : {}),
      checklist: safeProjectValue(Array.isArray(research.checklist) ? research.checklist.slice(0, 12) : []),
      attachedResources: safeProjectValue(Array.isArray(research.attachedResources) ? research.attachedResources.slice(0, 12) : []),
    },
    design: {
      productGoal: safeText(design.productGoal),
      selectedUsers: safeProjectValue(Array.isArray(design.selectedUsers) ? design.selectedUsers.slice(0, 12) : []),
      customUserRole: safeText(design.customUserRole, 200),
      userImportance: safeText(design.userImportance, 600),
      v1Features: safeProjectValue(Array.isArray(design.v1Features) ? design.v1Features.slice(0, 12) : []),
      screens: safeProjectValue(Array.isArray(design.screens) ? design.screens.slice(0, 12) : []),
      sketches: designSketches,
      journeySteps: safeProjectValue(Array.isArray(design.journeySteps) ? design.journeySteps.slice(0, 12) : []),
      designDecisions: safeText(design.designDecisions, 600),
    },
    plan: {
      modules: safeProjectValue(Array.isArray(plan.modules) ? plan.modules.slice(0, 16) : []),
      techDecisions: safeProjectValue(plan.techDecisions && typeof plan.techDecisions === "object" ? plan.techDecisions : {}),
      dbEntities: safeProjectValue(Array.isArray(plan.dbEntities) ? plan.dbEntities.slice(0, 16) : []),
      flowSteps: safeProjectValue(Array.isArray(plan.flowSteps) ? plan.flowSteps.slice(0, 16) : []),
      roadmapPhases: safeProjectValue(Array.isArray(plan.roadmapPhases) ? plan.roadmapPhases.slice(0, 16) : []),
      risksText: safeText(plan.risksText, 800),
    },
    deploy: {
      hostingPlatform: safeText(deploy.hostingPlatform, 120),
      deploymentMethod: safeText(deploy.deploymentMethod, 120),
      liveUrl: safeText(deploy.liveUrl, 300),
    },
  };
}

export async function buildNovaProjectContext(
  identity: AuthenticatedIdentity,
  input: NovaContextInput
): Promise<NovaProjectContext> {
  const problemId = safeText(input.problemId, 120);
  const question = safeText(input.question, 4_000);
  if (!problemId) throw Object.assign(new Error("problemId is required"), { status: 400 });
  if (!question) throw Object.assign(new Error("A user question is required"), { status: 400 });

  const { userId } = await requireOwnedWorkspace(identity, problemId);
  const db = await getDb();
  const [problemDoc, journeyDoc, activitySnapshot, learningRecord] = await Promise.all([
    db.collection("problems").findOne({ problemId }, { projection: { _id: 0 } }),
    db.collection("user_journeys").findOne(
      persistedJourneyScope(identity.userIds, problemId),
      { projection: { _id: 0 } }
    ),
    getNovaProjectActivity(userId, problemId, 30),
    getOrCreateLearningRecord(db, userId, problemId),
  ]);
  if (!problemDoc) throw Object.assign(new Error("Project problem record was not found"), { status: 404 });

  const problem = problemDoc as unknown as ProblemData;
  const {
    recentActivity,
    completedTaskIds,
    latestTaskId,
    blockedTaskIds,
  } = activitySnapshot;
  const workspace = deriveBuildWorkspace(problem);
  if (!workspace.missions.length) {
    throw Object.assign(new Error("No authored development tasks are available for this project"), { status: 409 });
  }
  const journeyPhase = readPersistedJourneyPhase(journeyDoc);
  const taskProgress = deriveProjectTaskProgress(
    workspace.missions,
    completedTaskIds,
    latestTaskId,
    blockedTaskIds
  );
  const activeMission = workspace.missions.find((mission) =>
    mission.id === taskProgress.activeTaskId
  ) || null;
  const nextMission = workspace.missions.find((mission) =>
    mission.id === taskProgress.nextTaskId
  ) || null;

  const root = workspaceDir(userId, problemId);
  const workspaceTree = listWorkspaceTreeBounded(root, {
    maxDepth: 8,
    maxFiles: 220,
    maxEntries: 600,
  });
  const allPaths = flattenTree(workspaceTree.tree)
    .filter(isSafeContextPath)
    .slice(0, 220);
  const mentorModeUpper = safeText(input.mentorMode, 30).toUpperCase();
  const mode = detectRequestMode(question, mentorModeUpper);
  const activeFile = safeText(input.activeFile, 240).replace(/\\/g, "/");
  const shouldReadWorkspaceSource =
    mentorModeUpper !== "WELCOME" &&
    mentorModeUpper !== "VERIFY" &&
    (mode !== "project_question" || Boolean(activeFile));
  const selectedPaths = shouldReadWorkspaceSource
    ? selectRelevantWorkspacePaths(allPaths, question, activeFile, MAX_FILE_COUNT)
    : [];
  const selectedContent = new Map<string, string>();
  const unavailablePaths: string[] = [];
  let sourceBudget = MAX_SOURCE_CONTEXT_CHARS;
  for (const filePath of selectedPaths) {
    if (sourceBudget <= 0) break;
    if (filePath === "package.json") continue;
    const result = readBoundedFile(root, filePath);
    if (result.unavailable) {
      unavailablePaths.push(filePath);
      continue;
    }
    const content = result.content.slice(0, sourceBudget);
    sourceBudget -= content.length;
    if (content) selectedContent.set(filePath, content);
  }
  const relatedPaths = shouldReadWorkspaceSource
    ? [...selectedContent.entries()]
        .flatMap(([filePath, content]) =>
          resolveWorkspaceImports(filePath, content, allPaths, MAX_RELATED_FILE_COUNT)
        )
        .filter((filePath, index, paths) =>
          !selectedContent.has(filePath) && paths.indexOf(filePath) === index
        )
        .slice(0, MAX_RELATED_FILE_COUNT)
    : [];
  for (const filePath of relatedPaths) {
    if (sourceBudget <= 0) break;
    const result = readBoundedFile(root, filePath);
    if (result.unavailable) {
      unavailablePaths.push(filePath);
      continue;
    }
    const content = result.content.slice(0, sourceBudget);
    sourceBudget -= content.length;
    if (content) selectedContent.set(filePath, content);
  }
  const sourceFiles = [...selectedContent.entries()].map(([filePath, content]) => ({
    path: filePath,
    content,
  }));
  const packageManifest = shouldReadWorkspaceSource && allPaths.includes("package.json")
    ? readBoundedFile(root, "package.json", 16_000)
    : { content: "", unavailable: false };
  if (packageManifest.unavailable) unavailablePaths.push("package.json");
  const packageSummary = summarizeWorkspacePackages(packageManifest.content, allPaths);
  const dependencies = packageSummary.dependencies;

  const architectureFiles = allPaths.filter((file) =>
    /(^|\/)(models?|schemas?|db|database|services?|api|routes?)(\/|\.|$)|(^|\/)(route|layout|middleware)\.[jt]sx?$|^prisma\/schema\.prisma$/i.test(file)
  ).slice(0, 20);
  const topics = inferWorkspaceTopics(question);
  const structure = summarizeWorkspaceStructure(allPaths, workspaceTree.truncated);
  const journey = actualJourneySummary(journeyDoc as Record<string, unknown> | null);
  const roadmap = describeProgress(workspace.missions, taskProgress, journeyPhase);
  const execution = summarizeExecution(input.execution, recentActivity).slice(0, 2_500);

  const productFacts = {
    projectName: workspace.productName,
    problemTitle: safeText(problem.title, 400),
    problemDescription: safeText(problem.problemStatement, 1_500),
    category: safeText(problem.category, 100),
    currentPhase: journey?.currentPhase ?? null,
    currentPhaseName: journey?.currentPhaseName ?? null,
    status: journey?.status ?? "in_progress",
    discoveryBrief: safeProjectValue(problem.relatedInformation || {}),
    discoveryAnswers: journey?.discover || null,
    researchFindings: journey?.research || null,
    productDesign: journey?.design || null,
    architecturePlan: journey?.plan || null,
    deployStatus: journey?.deploy || null,
    authoredBuildObjective: safeText(problem.build?.objective || workspace.buildObjective, 800),
    authoredRequirements: safeProjectValue(problem.build?.tasks?.slice(0, 20).map((task) => ({
      id: task.id,
      title: task.title,
      requirements: task.requirements,
      validationCriteria: task.validationCriteria,
      dependsOn: task.dependsOn,
    })) || []),
    validationCriteria: safeProjectValue(problem.build?.validationCriteria || []),
    constraints: safeProjectValue(problem.build?.constraints?.slice(0, 12) || workspace.constraints.slice(0, 12)),
    projectHints: safeProjectValue(problem.build?.hints || []),
    expectedOutcome: safeText(problem.build?.expectedOutcome || workspace.expectedOutcome, 600),
  };
  const codeSection = sourceFiles.length
    ? sourceFiles.map((file) => {
        const imports = resolveWorkspaceImports(file.path, file.content, allPaths, MAX_RELATED_FILE_COUNT);
        return [
          wrapUntrustedWorkspaceFile(file.path, file.content),
          `Direct local imports observed: ${imports.join(", ") || "none"}.`,
          `Source evidence: ${summarizeImplementationEvidence(file.content)}`,
        ].join("\n");
      }).join("\n\n")
    : "No workspace source files were loaded for this request.";
  const history = summarizeActivity(recentActivity.slice(0, 6));
  const contextParts = [
    `Request type: ${mode}. Student request (untrusted user content): ${JSON.stringify(question)}`,
    "Project access was verified against the authenticated student's owned workspace.",
    `Project facts (problem record and persisted journey; absent values are unknown): ${JSON.stringify(productFacts)}`,
    "Authored task plans describe intended work only; they are not evidence that functionality exists.",
    `Verified progress:\n${roadmap.slice(0, 3_000)}`,
    activeMission
      ? `Persisted active task details: ${safeText(activeMission.title, 250)}; ${safeText(activeMission.whatThisMeans, 400)}; acceptance criteria: ${activeMission.validationCriteria.map((criterion) => safeText(criterion, 250)).join("; ") || "not defined"}.`
      : "No active BuildOS task is currently recorded.",
    nextMission && nextMission.id !== activeMission?.id
      ? `Next valid task details: ${safeText(nextMission.title, 250)}; ${safeText(nextMission.whatThisMeans, 300)}.`
      : "",
    `Workspace structure: ${structure}`,
    dependencies.length
      ? `Workspace dependencies: ${dependencies.join(", ")}. Tech: ${JSON.stringify(packageSummary)}`
      : "",
    topics.length ? `Request areas: ${topics.join(", ")}.` : "",
    allPaths.length
      ? `Project file paths (capped): ${allPaths.join(", ").slice(0, MAX_CONTEXT_PATH_CHARS)}.`
      : "",
    architectureFiles.length
      ? `Architecture candidate paths: ${architectureFiles.join(", ").slice(0, 1_000)}.`
      : "",
    shouldReadWorkspaceSource ? `Selected files (untrusted project data):\n${codeSection}` : "",
    unavailablePaths.length
      ? `Unavailable files: ${[...new Set(unavailablePaths)].slice(0, 12).join(", ")}. Treat their contents as unknown.`
      : "",
    history ? `Recent implementation activity:\n${history.slice(0, 1_500)}` : "",
    execution ? `Execution evidence:\n${execution}` : "",
    activeFile ? `Current active file: ${allPaths.includes(activeFile) ? activeFile : "not present in this workspace"}.` : "",
    `Learning record:\n${deriveLearningSummary(learningRecord).slice(0, 1_000)}`,
  ].filter(Boolean);

  const prompt = redactSecrets(limitWorkspaceContext(contextParts.join("\n\n"), MAX_CONTEXT_CHARS));
  return {
    problem,
    workspace,
    activeMission,
    mode,
    roadmap,
    sourceFiles,
    filePaths: allPaths,
    dependencies,
    architectureFiles,
    journey,
    recentActivity,
    execution,
    prompt,
  };
}

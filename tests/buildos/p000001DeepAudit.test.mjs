import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

import { deriveBuildWorkspace, validateMissionCode } from "../../src/lib/buildWorkspace.ts";
import { validateWorkspaceDependencies } from "../../src/lib/buildos/validator.ts";
import { runWorkspaceValidation } from "../../src/lib/buildos/validation.ts";

const P000001_PROBLEM = {
  problemId: "P000001",
  title: "TrustWork — Freelance Payment Protection & Milestone Tracker",
  problemStatement:
    "Why do freelance clients and independent builders struggle with delayed payments, unclear project scope, and disputed milestones?",
  category: "Fintech & Freelance",
  difficulty: "Beginner",
  learning: { level: "Beginner" },
};

test("P000001 Deep Audit: all derived missions validate cleanly", async () => {
  const workspace = deriveBuildWorkspace(P000001_PROBLEM);
  assert.ok(workspace.missions.length >= 6, "Expected at least 6 missions for P000001");

  const templatePackageJson = fs.readFileSync(
    path.join(process.cwd(), "templates", "make-mistakes-beginner-template", "package.json"),
    "utf8"
  );

  for (const mission of workspace.missions) {
    const files = {
      "package.json": templatePackageJson,
      ...(workspace.fileContents[mission.id] || {}),
    };
    assert.ok(Object.keys(files).length > 0, `Mission ${mission.id} should have scaffold files`);

    // 1. Dependency graph validation
    const depResult = validateWorkspaceDependencies(files, "Beginner");
    assert.equal(
      depResult.valid,
      true,
      `Mission ${mission.id} (${mission.title}) failed dependency validation: ${JSON.stringify(depResult.errors)}`
    );

    // 2. Structured static validation pipeline
    const pipelineResult = await runWorkspaceValidation({
      userId: "audit-user",
      problemId: "P000001",
      executionId: `audit-${mission.id}`,
      files,
      level: "Beginner",
      mission,
    });
    const failedChecks = pipelineResult.checks.filter((c) => c.status === "failed");
    if (mission.ownership === "provided") {
      assert.equal(
        failedChecks.length,
        0,
        `Provided mission ${mission.id} failed checks: ${JSON.stringify(failedChecks)}`
      );
    }

    // 3. Mission completion validation for provided missions
    if (mission.ownership === "provided") {
      const check = validateMissionCode({ mission, files, hasRun: true });
      assert.equal(
        check.ok,
        true,
        `Provided mission ${mission.id} failed validateMissionCode: ${check.failures.join(", ")}`
      );
    }
  }
});

test("P000001 Deep Audit: EngagementForm with TS generics, <select>/<option>, lucide icons, comments, and typed sibling components runs without errors", () => {
  const files = {
    "app/types.ts": `
export interface FormData {
  fullName: string;
  email: string;
  company: string;
  serviceType: string;
  budget: string;
  projectDetails: string;
}

export type BudgetTier = "$5k - $10k" | "$10k - $25k" | "$25k+";
`,
    "app/StatusBadge.tsx": `
import React from "react";
import { ShieldCheck } from "lucide-react";

interface Props {
  label: string;
}

export const StatusBadge: React.FC<Props> = ({ label }) => {
  return (
    <span className="inline-flex items-center gap-1 text-xs">
      <ShieldCheck />
      {label}
    </span>
  );
};
`,
    "app/HelperCard.tsx": `
import React from "react";

// Deliberately shares 'interface Props' name with StatusBadge.tsx to test scope isolation
interface Props {
  note: string;
}

export function HelperCard({ note }: Props) {
  return <div>{note}</div>;
}
`,
    "app/api.ts": `
export async function submitEngagement(payload: { fullName: string }) {
  return { ok: true, id: "eng_1", fullName: payload.fullName };
}
`,
    "app/page.tsx": `"use client";
import React, { useState } from 'react';
import {
  Shield,
  CheckCircle2,
  DollarSign,
} from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import type { FormData } from "./types";
import { StatusBadge } from "./StatusBadge";
import { HelperCard } from "./HelperCard";
import { submitEngagement } from "./api";

// Note: students should import their brief; we do not strip comments containing the word import!
export default function EngagementForm() {
  const [formData, setFormData] = useState<FormData>({
    fullName: '',
    email: '',
    company: '',
    serviceType: 'Web Development',
    budget: '$5k - $10k',
    projectDetails: '',
  });
  const [submitted, setSubmitted] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    await submitEngagement({ fullName: formData.fullName });
    setSubmitted(true);
  }

  return (
    <main className="p-6 max-w-lg mx-auto">
      <StatusBadge label="Escrow Protected" />
      <HelperCard note="Please import your milestone checklist; then confirm." />
      <AnimatePresence>
        <motion.form initial={{ opacity: 0 }} animate={{ opacity: 1 }} onSubmit={handleSubmit}>
          <Shield />
          <DollarSign />
          <select
            value={formData.budget}
            onChange={(e) => setFormData({ ...formData, budget: e.target.value })}
          >
            <option value="$5k - $10k">$5k - $10k</option>
            <option value="$10k - $25k">$10k - $25k</option>
          </select>
          <button type="submit">
            <CheckCircle2 /> Submit Engagement
          </button>
        </motion.form>
      </AnimatePresence>
      {submitted ? <p>Saved</p> : null}
    </main>
  );
}
`,
  };

  const depResult = validateWorkspaceDependencies(files, "Beginner");
  assert.equal(depResult.valid, true, `Unexpected validation errors: ${JSON.stringify(depResult.errors)}`);
});

test("P000001 Deep Audit: alias and async exports with commented imports validate cleanly", () => {
  const depCheck = validateWorkspaceDependencies(
    {
      "app/page.tsx": `
// import { NonExistent } from "./NonExistent";
import { publicFn, asyncFn } from "./helpers";
export default function Page() { void publicFn(); void asyncFn(); return <div />; }
`,
      "app/helpers.ts": `
function internalFn() { return 1; }
export { internalFn as publicFn };
export async function asyncFn() { return 2; }
`,
    },
    "Beginner"
  );
  assert.equal(depCheck.valid, true, `Expected alias & async exports to validate: ${JSON.stringify(depCheck.errors)}`);
});

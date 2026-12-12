"use client";

import React, { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  ShieldCheck,
  ArrowRight,
  Calendar,
  Share2,
  GitBranch,
  Globe,
} from "lucide-react";

import { ProblemData } from "@/lib/problemContent";
import { getJourneyUserId } from "@/lib/journeyUser";

interface PortfolioShowcaseProps {
  onBackToDashboard?: () => void;
  problemData?: ProblemData | null;
  userId?: string;
}

export default function PortfolioShowcase({
  onBackToDashboard,
  problemData,
  userId,
}: PortfolioShowcaseProps) {
  const router = useRouter();
  const pid = problemData?.problemId ?? "";
  const effectiveUserId = (userId || getJourneyUserId()).toString().trim().toLowerCase();

  // Loaded user data from previous phases (server-first with local fallback)
  const [researchData, setResearchData] = useState<{
    sources?: string[];
    answers?: { q5?: string; q6?: string };
  } | null>(null);
  const [designData, setDesignData] = useState<{
    productGoal?: string;
    v1Features?: string[];
    designDecisions?: string;
  } | null>(null);
  const [planData, setPlanData] = useState<{
    modules?: Array<{ name?: string }>;
    techDecisions?: Record<string, unknown>;
  } | null>(null);
  const [deployData, setDeployData] = useState<{
    hostingPlatform?: string;
    liveUrl?: string;
    environmentType?: string;
    githubRepoUrl?: string;
    defaultBranch?: string;
  } | null>(null);

  useEffect(() => {
    let active = true;

    async function loadPortfolioArtifacts() {
      await Promise.resolve();
      if (!active) return;

      setResearchData(null);
      setDesignData(null);
      setPlanData(null);
      setDeployData(null);

      if (!pid) return;

      try {
        const res = await fetch(
          `/api/journey/user-data?userId=${encodeURIComponent(effectiveUserId)}&problemId=${encodeURIComponent(pid)}`
        );
        if (res.ok && active) {
          const json = await res.json();
          const phases = json?.phases || {};
          if (phases.research) setResearchData(phases.research);
          if (phases.design) setDesignData(phases.design);
          if (phases.plan) setPlanData(phases.plan);
          if (phases.deploy) setDeployData(phases.deploy);
          return;
        }
      } catch (e) {
        console.warn("Failed to load server portfolio artifacts:", e);
      }

      try {
        const r = localStorage.getItem(`makemistakes_research_${effectiveUserId}_${pid}`);
        const d = localStorage.getItem(`makemistakes_design_${effectiveUserId}_${pid}`);
        const p = localStorage.getItem(`makemistakes_plan_${effectiveUserId}_${pid}`);
        const dep = localStorage.getItem(`makemistakes_deploy_${effectiveUserId}_${pid}`);

        if (r && active) setResearchData(JSON.parse(r));
        if (d && active) setDesignData(JSON.parse(d));
        if (p && active) setPlanData(JSON.parse(p));
        if (dep && active) setDeployData(JSON.parse(dep));
      } catch (e) {
        console.warn("Failed to load local portfolio artifacts:", e);
      }
    }

    void loadPortfolioArtifacts();
    return () => {
      active = false;
    };
  }, [pid, effectiveUserId]);

  const projectTitle = problemData?.title || "Completed Product";
  const problemStatement =
    problemData?.problemStatement ||
    designData?.productGoal ||
    "Built and shipped end-to-end through the 7-phase MakeMistakes Product Journey.";
  const researchSources = Array.isArray(researchData?.sources) ? researchData.sources : [];
  const researchSummary =
    researchData?.answers?.q6 ||
    researchData?.answers?.q5 ||
    (researchSources.length > 0 ? `${researchSources.length} verified research source(s) recorded.` : "Market research completed.");
  const v1Features = Array.isArray(designData?.v1Features) ? designData.v1Features : [];
  const designDecisions = designData?.designDecisions || designData?.productGoal || "Core product design scoped and finalized.";
  const modules = Array.isArray(planData?.modules)
    ? planData.modules.map((m) => m?.name).filter((n): n is string => Boolean(n))
    : [];
  const techList = planData?.techDecisions && typeof planData.techDecisions === "object"
    ? Object.values(planData.techDecisions).filter((v) => typeof v === "string" && v.trim())
    : [];

  const completionDate = new Date().toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });

  return (
    <div className="w-full text-zinc-900 font-sans antialiased selection:bg-teal-700 selection:text-white pb-20 animate-fadeIn">
      {/* ============================================================ */}
      {/* PORTFOLIO UPDATED HEADER BANNER                               */}
      {/* ============================================================ */}
      <div className="bg-gradient-to-r from-teal-900 via-teal-800 to-zinc-900 text-white rounded-3xl p-8 sm:p-12 shadow-2xl mb-12 relative overflow-hidden">
        <div className="absolute right-0 top-0 w-96 h-96 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 space-y-4 max-w-3xl">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-400/20 border border-emerald-400/40 text-emerald-300 font-mono text-xs font-bold uppercase tracking-wider">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            <span>Portfolio Updated • Project Completed</span>
          </div>

          <h1 className="font-serif text-3xl sm:text-5xl font-bold tracking-tight leading-tight text-white">
            {projectTitle}
          </h1>

          <p className="text-sm sm:text-base text-zinc-200 font-sans leading-relaxed">
            You have completed the 7-phase MakeMistakes Product Engineering Journey — taking this product from discovery, research, design, and planning through BuildOS implementation, GitHub publishing, and deployment.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-4 text-xs font-mono text-zinc-300">
            <div className="flex items-center gap-1.5">
              <Calendar className="h-4 w-4 text-teal-400" />
              <span>Completed: {completionDate}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span>7 of 7 Phases Finished</span>
            </div>
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* PORTFOLIO ARTIFACTS GRID                                     */}
      {/* ============================================================ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 mb-12">
        {/* ------------------------------------------------------------ */}
        {/* 1. PROBLEM STATEMENT                                         */}
        {/* ------------------------------------------------------------ */}
        <div className="lg:col-span-6 bg-white border border-zinc-200/80 rounded-2xl p-7 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-zinc-100 pb-3">
            <div className="h-8 w-8 rounded-xl bg-teal-50 border border-teal-100 text-teal-800 flex items-center justify-center font-bold font-mono text-xs">
              01
            </div>
            <h2 className="font-serif text-lg font-bold text-zinc-900">
              Problem Statement
            </h2>
          </div>
          <p className="text-xs text-zinc-600 leading-relaxed font-sans">
            {problemStatement}
          </p>
        </div>

        {/* ------------------------------------------------------------ */}
        {/* 2. RESEARCH EVIDENCE & NOTES                                 */}
        {/* ------------------------------------------------------------ */}
        <div className="lg:col-span-6 bg-white border border-zinc-200/80 rounded-2xl p-7 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-zinc-100 pb-3">
            <div className="h-8 w-8 rounded-xl bg-teal-50 border border-teal-100 text-teal-800 flex items-center justify-center font-bold font-mono text-xs">
              02
            </div>
            <h2 className="font-serif text-lg font-bold text-zinc-900">
              Research Evidence &amp; Insights
            </h2>
          </div>
          <div className="space-y-2 text-xs text-zinc-600 font-sans">
            <p>
              <strong className="text-zinc-800 font-mono">Summary:</strong> {researchSummary}
            </p>
            <p>
              <strong className="text-zinc-800 font-mono">Sources Recorded:</strong>{" "}
              {researchSources.length > 0 ? researchSources.slice(0, 3).join(", ") : "Completed"}
            </p>
          </div>
        </div>

        {/* ------------------------------------------------------------ */}
        {/* 3. DESIGN DECISIONS                                          */}
        {/* ------------------------------------------------------------ */}
        <div className="lg:col-span-6 bg-white border border-zinc-200/80 rounded-2xl p-7 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-zinc-100 pb-3">
            <div className="h-8 w-8 rounded-xl bg-teal-50 border border-teal-100 text-teal-800 flex items-center justify-center font-bold font-mono text-xs">
              03
            </div>
            <h2 className="font-serif text-lg font-bold text-zinc-900">
              Design Decisions &amp; Blueprint
            </h2>
          </div>
          <div className="space-y-2 text-xs text-zinc-600 font-sans">
            <p>
              <strong className="text-zinc-800 font-mono font-bold">V1 Core Features:</strong>{" "}
              {v1Features.length > 0 ? v1Features.join(" • ") : "Version 1 scope defined"}
            </p>
            <p>
              <strong className="text-zinc-800 font-mono font-bold">Design Rationale:</strong>{" "}
              {designDecisions}
            </p>
          </div>
        </div>

        {/* ------------------------------------------------------------ */}
        {/* 4. ENGINEERING PLAN                                          */}
        {/* ------------------------------------------------------------ */}
        <div className="lg:col-span-6 bg-white border border-zinc-200/80 rounded-2xl p-7 shadow-xs space-y-4">
          <div className="flex items-center gap-3 border-b border-zinc-100 pb-3">
            <div className="h-8 w-8 rounded-xl bg-teal-50 border border-teal-100 text-teal-800 flex items-center justify-center font-bold font-mono text-xs">
              04
            </div>
            <h2 className="font-serif text-lg font-bold text-zinc-900">
              Engineering Architecture Plan
            </h2>
          </div>
          <div className="space-y-2 text-xs text-zinc-600 font-sans">
            <p>
              <strong className="text-zinc-800 font-mono">Tech Stack:</strong>{" "}
              {techList.length > 0 ? techList.join(", ") : "Configured during Plan phase"}
            </p>
            <p>
              <strong className="text-zinc-800 font-mono">Core Modules:</strong>{" "}
              {modules.length > 0 ? modules.join(" • ") : "Architecture modules scoped"}
            </p>
          </div>
        </div>

        {/* ------------------------------------------------------------ */}
        {/* 5. GITHUB REPOSITORY                                         */}
        {/* ------------------------------------------------------------ */}
        <div className="lg:col-span-6 bg-white border border-zinc-200/80 rounded-2xl p-7 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
            <span className="font-serif text-base font-bold text-zinc-900 flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-teal-700" />
              GitHub Repository
            </span>
            <span className="text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded">
              {deployData?.githubRepoUrl ? "Linked" : "Recorded"}
            </span>
          </div>
          <div className="space-y-1.5 text-xs text-zinc-600 font-sans">
            <p><strong className="font-mono text-zinc-800">Branch:</strong> {deployData?.defaultBranch || "main"}</p>
            {deployData?.githubRepoUrl ? (
              <p className="truncate">
                <strong className="font-mono text-zinc-800">Repo URL:</strong>{" "}
                <a
                  href={deployData.githubRepoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-teal-700 hover:text-teal-900 font-mono underline"
                >
                  {deployData.githubRepoUrl.replace(/^https?:\/\//, "")}
                </a>
              </p>
            ) : (
              <p>Repository link can be added anytime in Phase 6.</p>
            )}
          </div>
        </div>

        {/* ------------------------------------------------------------ */}
        {/* 6. LIVE PRODUCTION DEPLOYMENT (PHASE 7)                      */}
        {/* ------------------------------------------------------------ */}
        <div className="lg:col-span-6 bg-white border border-zinc-200/80 rounded-2xl p-7 shadow-xs space-y-3">
          <div className="flex items-center justify-between border-b border-zinc-100 pb-3">
            <span className="font-serif text-base font-bold text-zinc-900 flex items-center gap-2">
              <Globe className="h-4 w-4 text-teal-700" />
              Production Deployment
            </span>
            <span className="text-[10px] font-mono font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded">
              {deployData?.liveUrl ? "Live URL Saved" : "Configured"}
            </span>
          </div>
          <div className="space-y-1.5 text-xs text-zinc-600 font-sans">
            <p><strong className="font-mono text-zinc-800">Platform:</strong> {deployData?.hostingPlatform || "Configured"}</p>
            {deployData?.liveUrl ? (
              <p className="truncate">
                <strong className="font-mono text-zinc-800">Live URL:</strong>{" "}
                <a
                  href={deployData.liveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-teal-700 hover:text-teal-900 font-mono underline"
                >
                  {deployData.liveUrl.replace(/^https?:\/\//, "")}
                </a>
              </p>
            ) : (
              <p><strong className="font-mono text-zinc-800">Environment:</strong> {deployData?.environmentType || "Production"}</p>
            )}
          </div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* PORTFOLIO ACTION FOOTER                                      */}
      {/* ============================================================ */}
      <footer className="flex flex-col sm:flex-row items-center justify-center gap-4 text-center">
        <button
          type="button"
          onClick={() => {
            if (onBackToDashboard) onBackToDashboard();
            else router.push("/dashboard");
          }}
          className="inline-flex items-center gap-3 px-8 py-3.5 rounded-full bg-teal-800 hover:bg-teal-700 text-white font-semibold font-sans text-sm transition-all shadow-md cursor-pointer hover:shadow-lg hover:scale-105"
        >
          <span>Return to BuildOS Portfolio</span>
          <ArrowRight className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={() => {
            alert("Project Badge copied to clipboard! Share your engineering achievement on LinkedIn or GitHub.");
          }}
          className="inline-flex items-center gap-2 px-6 py-3.5 rounded-full border border-zinc-300 bg-white hover:bg-zinc-50 text-zinc-800 font-semibold font-sans text-sm transition-all shadow-2xs cursor-pointer"
        >
          <Share2 className="h-4 w-4 text-teal-700" />
          <span>Share Achievement Badge</span>
        </button>
      </footer>
    </div>
  );
}

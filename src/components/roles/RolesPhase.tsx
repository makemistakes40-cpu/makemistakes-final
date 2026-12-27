"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Lock } from "lucide-react";
import { ROLES, ROLE_COUNT, STAGES, findRole, isRoleOpen, rolesInStage } from "@/lib/roles/guide";
import type { RoleState, RolesView } from "@/lib/roles/work";
import AskNova from "./AskNova";
import RoleTask from "./RoleTask";
import LogoLoader from "@/components/ui/LogoLoader";

/** Step 5: the student does a piece of the work of every role. */
export default function RolesPhase({
  problemId,
  onComplete,
  onMissingStep,
}: {
  problemId: string;
  onComplete: () => void;
  onMissingStep: (step: number) => void;
}) {
  const [view, setView] = useState<RolesView | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [openId, setOpenId] = useState(ROLES[0].id);
  const [chat, setChat] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/roles?problemId=${encodeURIComponent(problemId)}`, { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error);
        return data as RolesView;
      })
      .then((data) => {
        if (!active) return;
        if (data.missingStep) return onMissingStep(data.missingStep);
        setView(data);
        setOpenId((ROLES.find((role) => !data.roles[role.id]?.doneAt) ?? ROLES[0]).id);
      })
      .catch((error) => active && setFailed(error?.message || "Your work could not be loaded. Please try again."));
    return () => {
      active = false;
    };
    // Loads once per project, and again when the student asks for it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [problemId, attempt]);

  const change = useCallback((roleId: string, changed: Partial<RoleState>) => {
    setView((current) => {
      if (!current) return current;
      const state = { ...(current.roles[roleId] ?? { draft: {} }), ...changed };
      return { ...current, roles: { ...current.roles, [roleId]: state } };
    });
  }, []);
  const closeChat = useCallback(() => setChat(false), []);

  if (failed) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <p role="alert" className="text-zinc-800">{failed}</p>
        <button
          type="button"
          onClick={() => {
            setFailed(null);
            setAttempt((count) => count + 1);
          }}
          className="mt-5 rounded-lg bg-teal-800 px-6 py-3 text-sm font-semibold text-white hover:bg-teal-900 cursor-pointer"
        >
          Try again
        </button>
      </div>
    );
  }
  if (!view) return <LogoLoader label="Loading your team…" />;

  const isDone = (id: string) => Boolean(view.roles[id]?.doneAt);
  const isOpen = (id: string) => isRoleOpen(findRole(id)!, isDone);
  const doneCount = ROLES.filter((role) => isDone(role.id)).length;
  const role = findRole(openId)!;
  const index = ROLES.indexOf(role);
  const nextRole =
    ROLES.slice(index + 1).find((item) => !isDone(item.id) && isOpen(item.id)) ??
    ROLES.find((item) => !isDone(item.id) && isOpen(item.id));

  const show = (id: string) => {
    setOpenId(id);
    document.getElementById("role-top")?.scrollIntoView();
  };

  return (
    <div id="role-top" className="mx-auto w-full max-w-6xl scroll-mt-20 pb-24">
      <p className="mb-6 max-w-3xl text-zinc-700">
        A product needs many people. Take <b>{view.facts.title}</b> through all {ROLE_COUNT}{" "}
        roles and do a small piece of each one&apos;s work. You make the decisions. You don&apos;t write code.
      </p>

      <label className="mb-8 block lg:hidden">
        <span className="text-sm text-zinc-600">
          {doneCount} of {ROLE_COUNT} roles done
        </span>
        <select
          value={openId}
          onChange={(event) => show(event.target.value)}
          className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-3"
        >
          {STAGES.map((stage) => (
            <optgroup key={stage.id} label={stage.name}>
              {rolesInStage(stage.id).map((item) => (
                <option key={item.id} value={item.id} disabled={!isOpen(item.id)}>
                  {item.name}
                  {isDone(item.id) ? " (done)" : isOpen(item.id) ? "" : " (locked)"}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>

      <div className="grid gap-12 lg:grid-cols-[230px_minmax(0,1fr)]">
        <nav aria-label="Roles" className="hidden lg:block">
          <p className="text-sm text-zinc-600">
            {doneCount} of {ROLE_COUNT} roles done
          </p>
          <ol className="mt-4 space-y-5">
            {STAGES.map((stage) => (
              <li key={stage.id}>
                <p className="text-sm font-semibold">{stage.name}</p>
                <ul className="mt-1.5 space-y-0.5">
                  {rolesInStage(stage.id).map((item) => {
                    const open = isOpen(item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          disabled={!open}
                          onClick={() => show(item.id)}
                          aria-current={item.id === openId ? "step" : undefined}
                          title={open ? undefined : "Finish the stage before this one first"}
                          className={`flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-sm ${
                            item.id === openId
                              ? "bg-teal-800 font-semibold text-white"
                              : open
                                ? "text-zinc-800 hover:bg-zinc-200 cursor-pointer"
                                : "text-zinc-500"
                          }`}
                        >
                          {item.name}
                          {isDone(item.id) ? (
                            <Check aria-label="Done" className={`h-4 w-4 shrink-0 ${item.id === openId ? "text-white" : "text-emerald-700"}`} />
                          ) : (
                            !open && <Lock aria-label="Locked" className="h-3.5 w-3.5 shrink-0" />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </li>
            ))}
          </ol>
        </nav>

        <RoleTask
          key={openId}
          problemId={problemId}
          role={role}
          number={index + 1}
          total={ROLE_COUNT}
          states={view.roles}
          onChange={change}
          next={nextRole ? `Next role: ${nextRole.name}` : "Open my product file"}
          onNext={() => (nextRole ? show(nextRole.id) : onComplete())}
          onAskNova={() => setChat(true)}
        />
      </div>

      {chat && <AskNova problemId={problemId} role={role} onClose={closeChat} />}
    </div>
  );
}

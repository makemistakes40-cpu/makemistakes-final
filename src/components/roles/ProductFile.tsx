import { STAGES, rolesInStage } from "@/lib/roles/guide";
import { acceptedWork, type RoleStates } from "@/lib/roles/brief";
import type { ProductFacts } from "@/lib/roles/work";

/** Everything a student decided about one product, role by role. */
export default function ProductFile({
  facts,
  roles,
}: {
  facts: Pick<ProductFacts, "title" | "problem" | "goal">;
  roles: RoleStates;
}) {
  return (
    <div className="text-zinc-900">
      <h1 className="font-serif text-3xl leading-tight sm:text-4xl">{facts.title}</h1>
      {facts.problem && <p className="mt-3 max-w-prose text-zinc-700">{facts.problem}</p>}
      {STAGES.map((stage) => {
        const done = rolesInStage(stage.id)
          .map((role) => ({ role, work: acceptedWork(roles, role.id) }))
          .filter(({ work }) => work.length > 0);
        if (done.length === 0) return null;
        return (
          <section key={stage.id} className="mt-10 border-t border-zinc-300 pt-6">
            <h2 className="font-serif text-2xl">{stage.name}</h2>
            <p className="text-sm text-zinc-600">{stage.goal}</p>
            {done.map(({ role, work }) => (
              <div key={role.id} className="mt-7">
                <h3 className="text-lg font-semibold">{role.name}</h3>
                <dl className="mt-3 space-y-4">
                  {work.map(({ question, answer }) => (
                    <div key={question.id} className="break-inside-avoid">
                      <dt className="text-sm font-semibold text-zinc-700">{question.label}</dt>
                      {question.aiWrote && (
                        <dd className="mt-1 max-w-prose text-sm text-zinc-600">The AI tool wrote: “{question.aiWrote}”</dd>
                      )}
                      <dd className="mt-1 max-w-prose whitespace-pre-wrap break-words">{answer}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </section>
        );
      })}
    </div>
  );
}

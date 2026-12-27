import type { Interview } from "@/lib/interview";

/** A finished practice: every question, the student's answer and Nova's note. */
export default function InterviewFeedback({ interview, date, open }: { interview: Interview; date: string; open: boolean }) {
  const { questions, answers, notes = {}, message } = interview;
  const strong = questions.filter(({ id }) => notes[id]?.strong).length;
  return (
    <details open={open} className="mt-8 border-t border-zinc-300 pt-6">
      <summary className="cursor-pointer text-lg font-semibold">
        {strong} of {questions.length} answers were strong
        <span className="ml-2 text-sm font-normal text-zinc-600">{date}</span>
      </summary>
      {message && <p className="mt-4 text-zinc-800">{message}</p>}
      <ol className="mt-6 space-y-8">
        {questions.map(({ id, text }, index) => (
          <li key={id}>
            <p className="font-semibold">
              {index + 1}. {text}
            </p>
            <p className="mt-2 whitespace-pre-wrap border-l-2 border-zinc-300 pl-4 text-zinc-700">{answers[id]}</p>
            {notes[id] && (
              <p className={`mt-3 text-sm ${notes[id].strong ? "text-emerald-800" : "text-amber-800"}`}>
                <b className="font-semibold">{notes[id].strong ? "Strong." : "Needs work."}</b> {notes[id].text}
              </p>
            )}
          </li>
        ))}
      </ol>
    </details>
  );
}

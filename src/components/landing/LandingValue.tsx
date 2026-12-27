import { ROLE_COUNT, STAGES, rolesInStage, type StageId } from "@/lib/roles/guide";
import styles from "./landing.module.css";

/** The red notes follow one example product through the stages. */
const NOTES: Record<StageId, string> = {
  understand: "Clients pay up to half before seeing any work. Some freelancers disappear.",
  design: "Hold the money until the client approves each piece of work.",
  plan: "What must we remember? The job, its milestones, and who approved what.",
  build: "Tell the AI tool: one approval pays for one milestone, never the whole job.",
  check: "Oops! One approval paid out the whole project. Found it, fixed it.",
  launch: "Milestone is live, with a link to send to anyone.",
  improve: "Six of ten clients stop at the payment page. Ask them why.",
};

const OUTCOMES = [
  { title: "A product file", text: "The problem, your decisions in every role and your reasons, on one page you can print or share." },
  { title: "A live link, if you want one", text: "An AI tool builds the product from your decisions. You check its work and put it online." },
  { title: "A better idea of your job", text: "You've tried 14 roles, so you know which ones you liked and which internships to look for." },
];

export function About() {
  return (
    <section className={styles.about}>
      <div className={styles.in}>
        <p className={styles.statement}>
          Many students think a product is a frontend and a backend. It takes many more people than
          that. Here you take one product from start to finish and do a piece of everyone&apos;s work.
        </p>
        <div className={styles.goals}>
          <div>
            <h3>If you want an internship</h3>
            <p>
              Your resume probably lists the same projects as everyone else&apos;s. Here you make the
              decisions behind one product yourself. You can talk about them in the interview, and you
              know what each person on the team does.
            </p>
          </div>
          <div>
            <h3>If you want to build a startup</h3>
            <p>
              You have ideas but don&apos;t know where to begin. Here you start with a real problem,
              plan it the way a full team would, and end up with a first version you can put in front of
              real users.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}

export function Stages() {
  return (
    <section id="how" className={`${styles.sec} ${styles.in}`}>
      <h2>One product, seven stages, {ROLE_COUNT} roles</h2>
      <p className={styles.sub}>
        In each role you see what the person does all day, do one small piece of their work, and get
        it reviewed. No coding. The notes in red follow one example: a product that makes paying a
        freelancer safer.
      </p>
      <ol className={styles.stages}>
        {STAGES.map((stage) => (
          <li key={stage.id}>
            <h3>{stage.name}</h3>
            <p>
              {stage.goal}.
              <span className={styles.roles}>{rolesInStage(stage.id).map((role) => role.name).join(", ")}</span>
            </p>
            <p className={styles.pen}>{NOTES[stage.id]}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export function Outcome() {
  return (
    <section id="what-you-get" className={styles.leave}>
      <div className={`${styles.sec} ${styles.in}`}>
        <h2>You leave with something you can show and explain</h2>
        <div className={styles.gets}>
          {OUTCOMES.map((item) => (
            <div key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.text}</p>
            </div>
          ))}
        </div>
        <div className={styles.answer}>
          <p>An interviewer asks, &ldquo;What went wrong while you built it?&rdquo; You could say:</p>
          <blockquote>
            &ldquo;The AI tool paid out the whole project after one approval. My rule said one
            milestone at a time, so my test caught it.&rdquo;
          </blockquote>
        </div>
      </div>
    </section>
  );
}

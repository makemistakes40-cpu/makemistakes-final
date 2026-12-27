import styles from "./landing.module.css";

const STAGES = [
  {
    name: "Understand",
    text: "Study the problem, the people who have it and what already exists.",
    note: "Clients pay up to half before seeing any work. Some freelancers disappear.",
  },
  {
    name: "Design",
    text: "Decide what your product does, sketch the screens and plan the build.",
    note: "Hold the money until the client approves each piece of work.",
  },
  {
    name: "Build",
    text: "Write the code in your browser. When something breaks, work it out with your mentor.",
    note: "Oops! One approval paid out the whole project. Found it, fixed it.",
  },
  {
    name: "Launch",
    text: "Push the code to your own GitHub and put the product online.",
    note: "Milestone is live, with a link to send to anyone.",
  },
];

const OUTCOMES = [
  { title: "A live link", text: "Anyone can open your product and use it. It isn't a screenshot or a zip file." },
  { title: "Your code on GitHub", text: "It sits in your account, under your name, for anyone to read." },
  { title: "A portfolio page", text: "It explains the problem, the decisions you made and the result." },
];

export function About() {
  return (
    <section className={styles.about}>
      <div className={styles.in}>
        <p className={styles.statement}>
          MakeMistakes is where students and freshers build a real product before their first job.
          You pick up a problem people have, solve it yourself, and leave with work you can show.
        </p>
        <div className={styles.goals}>
          <div>
            <h3>If you want an internship</h3>
            <p>
              Your resume probably lists the same projects as everyone else&apos;s. Here you build one
              product from start to finish and make the decisions yourself, so you have something to
              talk about in the interview.
            </p>
          </div>
          <div>
            <h3>If you want to build a startup</h3>
            <p>
              You have ideas but don&apos;t know where to begin. Here you start with a real problem,
              research it, and end up with a first version you can put in front of real users.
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
      <h2>From a problem to a live product, in four stages</h2>
      <p className={styles.sub}>
        The notes in red follow one example: a product that makes paying a freelancer safer.
      </p>
      <ol className={styles.stages}>
        {STAGES.map((stage) => (
          <li key={stage.name}>
            <h3>{stage.name}</h3>
            <p>{stage.text}</p>
            <p className={styles.pen}>{stage.note}</p>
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
            &ldquo;One approval paid out the whole project. I found it, and now each milestone pays
            only its own amount.&rdquo;
          </blockquote>
        </div>
      </div>
    </section>
  );
}

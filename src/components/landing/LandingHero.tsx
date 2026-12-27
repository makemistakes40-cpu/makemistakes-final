import Link from "next/link";
import styles from "./landing.module.css";

const OLD_PROJECTS = [
  { name: "To-do list app", stroke: "M1 58C30 44 66 62 99 42" },
  { name: "Weather app", stroke: "M1 46C34 60 62 40 99 56" },
  { name: "Netflix clone", stroke: "M1 60C28 42 70 58 99 44" },
];

export function Logo() {
  return (
    <Link href="/" className={styles.logo}>
      <svg viewBox="3 22 309 233" aria-hidden="true">
        <path fill="#0c199d" d="M98.75 102.25L151 181.5 127.55 218.55 100 176.5 52.25 254.75H3ZM261.4 22.25C268.15 70 278.4 70 312 77 278.4 84 268.15 84 261.4 131.75 254.65 84 244.4 84 210.8 77 244.4 70 254.65 70 261.4 22.25Z" />
        <path fill="#000" d="M211.85 102.25L310.5 254.75H262.25L212.75 176.75 164.75 254.75H116Z" />
      </svg>
      MakeMistakes
    </Link>
  );
}

export function LandingHeader() {
  return (
    // role="banner" rather than <header>: globals.css recolours every <header> in the app's dark theme.
    <div role="banner" className={styles.header}>
      <div className={`${styles.in} ${styles.headerIn}`}>
        <Logo />
        <nav aria-label="Main" className={styles.nav}>
          <a href="#how">How it works</a>
          <a href="#what-you-get">What you get</a>
          <a href="#story">Our story</a>
          <a href="#pricing">Pricing</a>
        </nav>
        <div className={styles.account}>
          <Link href="/auth/student/login">Log in</Link>
          <Link href="/auth/student/signup" className={`${styles.button} ${styles.buttonSmall}`}>
            Sign up
          </Link>
        </div>
      </div>
    </div>
  );
}

export function LandingHero() {
  return (
    <section className={`${styles.in} ${styles.hero}`}>
      <div className={styles.pitch}>
        <h1>Build a real product. Use it to start up or land an internship.</h1>
        <p>
          Take one product from a real problem to launch, and do a piece of the work of every role
          behind it. AI can write the code. You learn to make the decisions.
        </p>
        <Link href="/auth/student/signup" className={styles.button}>
          Build your first product, free
        </Link>
      </div>

      <div
        className={styles.resume}
        role="img"
        aria-label="An example resume corrected in red pen. A to-do list app, weather app and Netflix clone are crossed out. One launched product with a live link is circled."
      >
        <b className={styles.resumeName}>Your Name</b>
        Third-year B.Tech, Computer Science
        <span className={styles.resumeHead}>Projects</span>
        <div className={styles.old}>
          <ul>
            {OLD_PROJECTS.map((project) => (
              <li key={project.name}>
                {project.name}
                <svg viewBox="0 0 100 100" preserveAspectRatio="none">
                  <path className={styles.ink} d={project.stroke} />
                </svg>
              </li>
            ))}
          </ul>
          <div className={styles.pen}>Everyone has these</div>
        </div>
        <div className={styles.new}>
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            <path
              className={styles.ink}
              d="M30 3C62-3 98 2 99 40 101 84 84 98 48 98 14 99 0 88 1 48 2 14 18 4 46 1"
            />
          </svg>
          <strong>Milestone</strong>
          <span>Holds a freelancer&apos;s payment until the client approves the work.</span>
          <span className={styles.newLinks}>Live site, product file</span>
        </div>
        <div className={`${styles.pen} ${styles.askMe}`}>Ask me anything about this one</div>
      </div>
    </section>
  );
}

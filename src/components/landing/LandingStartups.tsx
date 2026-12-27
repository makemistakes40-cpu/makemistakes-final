import styles from "./landing.module.css";

const CHECKS = [
  { q: "Is it real?", a: "The link opens, and you put it online yourself." },
  { q: "Does it work?", a: "Someone new can use its main features." },
  { q: "Is it yours?", a: "It matches the decisions in your own product file." },
  {
    q: "Can you explain it?",
    a: "You record a short video and answer three questions about your decisions.",
  },
  { q: "Is it good?", a: "A person marks it out of 100. You need 70." },
];

export function StartupPath() {
  return (
    <section id="startups" className={`${styles.sec} ${styles.in}`}>
      <h2>Good work should reach the people who hire</h2>
      <p className={styles.sub}>
        Finish two products in one domain, put them online and pass our quality check. With your permission, we&apos;ll
        share your profile with funded startups. If your work impresses them, they may contact you
        about an internship.
      </p>
      <div className={styles.levels}>
        <div>
          <b>2 products</b>
          <h3>Startup Ready</h3>
          <p>
            Both in one domain, such as Money, Health or Learning. If you say yes, startups can
            see your profile. You can reach this on the free plan.
          </p>
        </div>
        <div>
          <b>15 products</b>
          <h3>Top Builder</h3>
          <p>A higher level for students who keep going. Startups see your profile first.</p>
        </div>
      </div>

      <div className={styles.check}>
        <h3>We check your work before a startup sees it</h3>
        <div>
          <dl>
            {CHECKS.map((item) => (
              <div key={item.q}>
                <dt>{item.q}</dt>
                <dd>{item.a}</dd>
              </div>
            ))}
          </dl>
          <p>Didn&apos;t reach 70? We tell you what to fix, and you try again.</p>
        </div>
      </div>
      <p className={styles.small}>
        The startup network is new, and we check each company before it joins. An internship is the
        startup&apos;s decision, so we can&apos;t guarantee one.
      </p>
    </section>
  );
}

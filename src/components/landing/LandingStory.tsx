import Image from "next/image";
import styles from "./landing.module.css";

/**
 * The founder's section. Put a photo in public/assets and set `photo` to its
 * path (for example "/assets/founder.jpg").
 */
const FOUNDER: { name: string; role: string; photo: string } = {
  name: "Sai Sreekar Reddy",
  role: "Founder, MakeMistakes",
  photo: "",
};

export function Mistakes() {
  return (
    <section className={styles.wrong}>
      <div className={`${styles.sec} ${styles.in} ${styles.wrongGrid}`}>
        <h2>You&apos;ll get things wrong here. That&apos;s how you learn to get them right.</h2>
        <div>
          <p>
            Nova, your AI mentor, reads your work in every role. It tells you what is strong, what is
            missing, and what to think about next.
          </p>
          <p>
            It won&apos;t write the answer for you. You couldn&apos;t explain that in an interview.
          </p>
        </div>
      </div>
    </section>
  );
}

export function FounderStory() {
  return (
    <section id="story" className={`${styles.sec} ${styles.in} ${styles.story}`}>
      <div>
        <h2>Why we started MakeMistakes</h2>
        {FOUNDER.photo && (
          <Image
            src={FOUNDER.photo}
            alt={`${FOUNDER.name}, ${FOUNDER.role}`}
            width={720}
            height={900}
            className={styles.photo}
          />
        )}
      </div>
      <div className={styles.storyText}>
        <p>
          Students keep building the same to-do list, weather app and Netflix clone. The tutorial
          makes every decision, so there&apos;s little to learn.
        </p>
        <p>MakeMistakes gives them a real problem, room to get it wrong, and help to get it right.</p>
        <p className={`${styles.pen} ${styles.signature}`}>
          <span>{FOUNDER.name}</span>
          {FOUNDER.role}
        </p>
      </div>
    </section>
  );
}

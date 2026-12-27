import type { Metadata } from "next";
import { Kalam, Schibsted_Grotesk } from "next/font/google";
import { LandingHeader, LandingHero } from "@/components/landing/LandingHero";
import { About, Outcome, Stages } from "@/components/landing/LandingValue";
import { StartupPath } from "@/components/landing/LandingStartups";
import { FounderStory, Mistakes } from "@/components/landing/LandingStory";
import { LandingFooter, Pricing, Problems, Questions } from "@/components/landing/LandingDetails";
import styles from "@/components/landing/landing.module.css";

const schibsted = Schibsted_Grotesk({
  subsets: ["latin", "latin-ext"],
  variable: "--font-landing",
});

const kalam = Kalam({
  subsets: ["latin"],
  weight: ["400", "700"],
  variable: "--font-pen",
});

export const metadata: Metadata = {
  title: "MakeMistakes | Build a real product as a student",
  description:
    "Take one product from a real problem to launch and do a piece of the work of all 14 roles behind it. For students and freshers. No coding needed.",
};

export default function Home() {
  return (
    <div className={`${schibsted.variable} ${kalam.variable} ${styles.page}`}>
      <LandingHeader />
      <main>
        <LandingHero />
        <About />
        <Stages />
        <Outcome />
        <StartupPath />
        <Mistakes />
        <FounderStory />
        <Problems />
        <Pricing />
        <Questions />
      </main>
      <LandingFooter />
    </div>
  );
}

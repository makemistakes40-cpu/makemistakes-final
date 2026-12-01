"use client";

import React from "react";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/Button";

export default function Hero() {
  return (
    <section className="relative overflow-hidden bg-white pt-32 pb-20 md:pt-44 md:pb-28">
      {/* Ambient white-canvas glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[36rem] bg-[radial-gradient(ellipse_at_top,rgba(13,148,136,0.12),transparent_62%)]"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-teal-500/10 blur-3xl"
      />

      <div className="relative mx-auto max-w-4xl px-4 text-center sm:px-6 lg:px-8">
        {/* Primary headline */}
        <motion.h1
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: "easeOut" }}
          className="font-serif text-4xl leading-[1.08] tracking-tight text-zinc-900 sm:text-6xl md:text-7xl"
        >
          Stop watching tutorials.
          <br />
          <span className="text-teal-600">Break things. Ship real software.</span>
        </motion.h1>

        {/* Description */}
        <motion.p
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.12, ease: "easeOut" }}
          className="mx-auto mt-6 max-w-2xl font-sans text-base leading-relaxed text-zinc-600 sm:text-xl"
        >
          Pick a real-world problem statement, generate production code with AI, debug the mess, and deploy a live URL in hours—not semesters.
        </motion.p>

        {/* Primary CTA + offer details */}
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.22, ease: "easeOut" }}
          className="mt-10 flex flex-col items-center gap-4"
        >
          <Button
            variant="primary"
            size="lg"
            onClick={() => (window.location.href = "/auth/student/signup")}
          >
            Build Your First Product Free →
          </Button>
        </motion.div>
      </div>
    </section>
  );
}

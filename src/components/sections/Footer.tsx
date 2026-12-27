"use client";

import React from "react";
import Link from "next/link";
import { Github, Twitter, Linkedin } from "lucide-react";
import BrandLogo from "@/components/ui/BrandLogo";

export default function Footer() {
  return (
    <footer className="bg-[#FAF9F5] border-t border-zinc-200/80 pt-16 pb-12 text-zinc-600 font-sans">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-5 gap-10 pb-12 border-b border-zinc-200">
          <div className="md:col-span-2 space-y-4">
            <Link href="/" className="inline-flex items-center no-underline">
              <BrandLogo size="md" wordmarkVariant="split" titleClassName="text-xl" />
            </Link>

            <p className="text-xs text-zinc-500 leading-relaxed max-w-sm">
              Learn by building real software, breaking production specs, and debugging synthetic outages instead of passively watching video tutorials.
            </p>
          </div>

          <div className="space-y-3 text-xs">
            <h4 className="font-bold text-zinc-900 uppercase font-mono tracking-wider">Platform</h4>
            <ul className="space-y-2">
              <li><Link href="/#how" className="hover:text-zinc-900 transition-colors">How it works</Link></li>
              <li><Link href="/#problems" className="hover:text-zinc-900 transition-colors">Problems</Link></li>
              <li><Link href="/#startups" className="hover:text-zinc-900 transition-colors">Startup path</Link></li>
              <li><Link href="/#what-you-get" className="hover:text-zinc-900 transition-colors">What you get</Link></li>
            </ul>
          </div>

          <div className="space-y-3 text-xs">
            <h4 className="font-bold text-zinc-900 uppercase font-mono tracking-wider">Community</h4>
            <ul className="space-y-2">
              <li><a href="https://github.com/makemistakes40-cpu/mmp" target="_blank" rel="noreferrer" className="hover:text-zinc-900 transition-colors">GitHub Workspace</a></li>
              <li><a href="#" className="hover:text-zinc-900 transition-colors">Developer Blog</a></li>
              <li><a href="#" className="hover:text-zinc-900 transition-colors">System Architecture Guides</a></li>
            </ul>
          </div>

          <div className="space-y-3 text-xs">
            <h4 className="font-bold text-zinc-900 uppercase font-mono tracking-wider">Legal</h4>
            <ul className="space-y-2">
              <li><Link href="/privacy-policy" className="hover:text-zinc-900 transition-colors">Privacy Policy</Link></li>
              <li><Link href="/terms-and-conditions" className="hover:text-zinc-900 transition-colors">Terms & Conditions</Link></li>
              <li><Link href="/refund-policy" className="hover:text-zinc-900 transition-colors">Refund Policy</Link></li>
              <li><Link href="/cookie-policy" className="hover:text-zinc-900 transition-colors">Cookie Policy</Link></li>
              <li><Link href="/acceptable-use-policy" className="hover:text-zinc-900 transition-colors">Acceptable Use</Link></li>
              <li><Link href="/ai-usage-policy" className="hover:text-zinc-900 transition-colors">AI Usage Policy</Link></li>
              <li><Link href="/grievance-redressal" className="hover:text-zinc-900 transition-colors">Grievance Redressal</Link></li>
            </ul>
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-zinc-500 font-mono">
          <p>© {new Date().getFullYear()} MakeMistakes Inc. Built for ambitious developers.</p>
          <div className="flex items-center gap-4">
            <a href="https://github.com/makemistakes40-cpu/mmp" target="_blank" rel="noreferrer" className="hover:text-zinc-900 transition-colors">
              <Github className="w-4 h-4" />
            </a>
            <a href="#" className="hover:text-zinc-900 transition-colors">
              <Twitter className="w-4 h-4" />
            </a>
            <a href="#" className="hover:text-zinc-900 transition-colors">
              <Linkedin className="w-4 h-4" />
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}

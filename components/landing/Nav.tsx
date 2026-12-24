"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

export default function Nav() {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const fn = () => setScrolled(window.scrollY > 12);
    fn();
    window.addEventListener("scroll", fn, { passive: true });
    return () => window.removeEventListener("scroll", fn);
  }, []);

  return (
    <header className={`fixed top-0 inset-x-0 z-50 transition-all ${scrolled ? "glass" : "bg-transparent"}`}>
      <nav className="max-w-6xl mx-auto flex items-center justify-between px-5 h-16">
        <Link href="/" className="flex items-center gap-2.5">
          <img src="/icon.svg" alt="ZeroCut logo" className="w-8 h-8" />
          <span className="font-bold text-lg tracking-tight">
            Zero<span className="text-accent">Cut</span>
          </span>
          <span className="hidden sm:inline chip text-[10px] uppercase tracking-widest rounded-full px-2 py-0.5 text-zinc-400 ml-1">
            free forever
          </span>
        </Link>
        <div className="hidden md:flex items-center gap-7 text-sm text-zinc-400">
          <a href="#how" className="hover:text-white transition-colors">How it works</a>
          <a href="#features" className="hover:text-white transition-colors">Features</a>
          <a href="#compare" className="hover:text-white transition-colors">Compare</a>
          <a href="#faq" className="hover:text-white transition-colors">FAQ</a>
        </div>
        <Link
          href="/studio"
          className="btn-primary text-white text-sm font-semibold px-4 py-2 rounded-xl"
        >
          Open Studio — ₹0
        </Link>
      </nav>
    </header>
  );
}

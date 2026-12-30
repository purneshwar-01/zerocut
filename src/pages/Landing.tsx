import { Suspense, lazy, useEffect } from "react";
import Nav from "@/components/landing/Nav";
import Hero from "@/components/landing/Hero";
import Marquee from "@/components/landing/Marquee";
import HowItWorks from "@/components/landing/HowItWorks";
import Features from "@/components/landing/Features";
import Comparison from "@/components/landing/Comparison";
import FAQ from "@/components/landing/FAQ";
import Footer from "@/components/landing/Footer";
import { trackVisitedOnce } from "@/lib/analytics";

const Pricing = lazy(() => import("@/components/landing/Pricing"));

export default function Landing() {
  useEffect(() => {
    trackVisitedOnce("landing");
  }, []);

  return (
    <main className="relative overflow-x-clip bg-paper text-ink">
      <Nav />
      <Hero />
      <Marquee />
      <HowItWorks />
      <Features />
      <Suspense fallback={null}>
        <Pricing />
      </Suspense>
      <Comparison />
      <FAQ />
      <Footer />
    </main>
  );
}

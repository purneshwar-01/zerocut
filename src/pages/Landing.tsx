import Nav from "@/components/landing/Nav";
import Hero from "@/components/landing/Hero";
import Marquee from "@/components/landing/Marquee";
import HowItWorks from "@/components/landing/HowItWorks";
import Features from "@/components/landing/Features";
import Comparison from "@/components/landing/Comparison";
import FAQ from "@/components/landing/FAQ";
import Footer from "@/components/landing/Footer";

export default function Landing() {
  return (
    <main className="relative overflow-x-clip bg-paper text-ink">
      <Nav />
      <Hero />
      <Marquee />
      <HowItWorks />
      <Features />
      <Comparison />
      <FAQ />
      <Footer />
    </main>
  );
}

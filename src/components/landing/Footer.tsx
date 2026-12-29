import { Link } from "react-router-dom";

export default function Footer() {
  return (
    <footer className="bg-ink text-cream pt-20 pb-10 px-5">
      <div className="max-w-6xl mx-auto">
        <div className="grid md:grid-cols-[1.4fr_1fr_1fr] gap-12">
          <div>
            <div className="flex items-center gap-2.5 mb-4">
              <img src="/icon.svg" alt="ZeroCut" className="w-9 h-9" />
              <span className="font-display font-extrabold text-2xl tracking-tight">
                Zero<span className="text-accent">Cut</span>
              </span>
            </div>
            <p className="text-base text-dune-300 leading-relaxed max-w-sm mb-6">
              Privacy-first AI video editing. Your video stays on your device — edit faster, post
              cleaner, and scale only when you&apos;re ready.
            </p>
            <Link to="/studio" className="btn btn-accent px-6 py-3 text-sm">
              Start editing — free
            </Link>
          </div>
          <div className="text-base">
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-dune-400 mb-4">Product</div>
            <ul className="space-y-3 text-dune-300">
              <li><Link to="/studio" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Open Studio</Link></li>
              <li><a href="#how" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">How it works</a></li>
              <li><a href="#features" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Features</a></li>
              <li><a href="#compare" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Compare</a></li>
              <li><a href="#faq" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">FAQ</a></li>
            </ul>
          </div>
          <div className="text-base">
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-dune-400 mb-4">Legal &amp; Trust</div>
            <ul className="space-y-3 text-dune-300">
              <li><Link to="/billing" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Payment &amp; Security</Link></li>
              <li><Link to="/privacy" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Privacy Policy</Link></li>
              <li><Link to="/terms" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Terms of Service</Link></li>
              <li><Link to="/refund" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Refund Policy</Link></li>
              <li><Link to="/delete-account" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Delete Account</Link></li>
              <li><a href="mailto:purneshwar.dev@gmail.com" className="font-mono text-sm text-accent hover:underline underline-offset-4">purneshwar.dev@gmail.com</a></li>
            </ul>
          </div>
        </div>
        <div className="mt-16 pt-6 border-t border-dune-700 text-[13px] text-dune-400 flex flex-wrap gap-3 justify-between">
          <span>© 2026 ZeroCut. All rights reserved.</span>
          <span>Browser-native AI video editing</span>
        </div>
      </div>
    </footer>
  );
}

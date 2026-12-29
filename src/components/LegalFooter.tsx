import { Link } from "react-router-dom";

export default function LegalFooter() {
  return (
    <footer className="mt-10 pt-6 border-t-2 border-ink/15 text-xs text-dune-600 flex flex-col gap-3">
      <nav aria-label="Legal and trust links" className="flex flex-wrap gap-x-5 gap-y-2 font-medium">
        <Link to="/billing" className="hover:text-ink underline underline-offset-4">
          Payment &amp; Security
        </Link>
        <Link to="/privacy" className="hover:text-ink underline underline-offset-4">
          Privacy Policy
        </Link>
        <Link to="/terms" className="hover:text-ink underline underline-offset-4">
          Terms of Service
        </Link>
        <Link to="/refund" className="hover:text-ink underline underline-offset-4">
          Refund Policy
        </Link>
        <Link to="/delete-account" className="hover:text-ink underline underline-offset-4">
          Delete Account
        </Link>
        <a
          href="mailto:purneshwar.dev@gmail.com"
          className="text-brand font-mono hover:underline underline-offset-4"
        >
          purneshwar.dev@gmail.com
        </a>
      </nav>
      <div className="flex flex-wrap justify-between gap-2 text-[11px] font-mono text-dune-500">
        <span>© 2026 ZeroCut. All rights reserved.</span>
        <span>https://zerocut.purneshwar-dev.workers.dev</span>
      </div>
    </footer>
  );
}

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
            <p className="text-base text-dune-300 leading-relaxed max-w-sm">
              AI video editing that costs nothing because it runs on nothing but your device.
              Edit less. Post more. Pay nothing.
            </p>
            <Link to="/studio" className="btn btn-accent px-6 py-3 text-sm">
              Start cutting — ₹0
            </Link>
          </div>
          <div className="text-base">
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-dune-400 mb-4">Product</div>
            <ul className="space-y-3 text-dune-300">
              <li><a href="/studio" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Studio</a></li>
              <li><a href="#features" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Features</a></li>
              <li><a href="#compare" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Compare with CutAI</a></li>
              <li><a href="#faq" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">FAQ</a></li>
            </ul>
          </div>
          <div className="text-base">
            <div className="font-mono text-xs font-bold uppercase tracking-widest text-dune-400 mb-4">Legal &amp; Open source</div>
            <ul className="space-y-3 text-dune-300">
              <li><Link to="/privacy" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Privacy Policy</Link></li>
              <li><Link to="/terms" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Terms of Service</Link></li>
              <li><Link to="/delete-account" className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2">Delete Account</Link></li>
              <li>
                <a
                  href="https://github.com/purneshwar-01/zerocut"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-cream underline-offset-4 hover:underline decoration-accent decoration-2"
                >
                  GitHub — purneshwar-01/zerocut
                </a>
              </li>
            </ul>
          </div>
        </div>
        <div className="mt-16 pt-6 border-t border-dune-700 text-[13px] text-dune-400 flex flex-wrap gap-3 justify-between">
          <span>© {new Date().getFullYear()} ZeroCut · MIT</span>
          <span>Independent project. Not affiliated with CutAI / usecutai.com.</span>
        </div>
      </div>
    </footer>
  );
}

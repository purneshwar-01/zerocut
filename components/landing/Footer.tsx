import Link from "next/link";

export default function Footer() {
  return (
    <footer className="border-t border-line py-14 px-5">
      <div className="max-w-6xl mx-auto grid md:grid-cols-3 gap-10">
        <div>
          <div className="flex items-center gap-2.5 mb-3">
            <img src="/icon.svg" alt="ZeroCut" className="w-7 h-7" />
            <span className="font-bold">Zero<span className="text-accent">Cut</span></span>
          </div>
          <p className="text-sm text-zinc-500 leading-relaxed max-w-xs">
            AI video editing that costs nothing because it runs on nothing but your device.
            Edit less. Post more. Pay nothing.
          </p>
        </div>
        <div className="text-sm">
          <div className="text-zinc-400 font-semibold mb-3">Product</div>
          <ul className="space-y-2 text-zinc-500">
            <li><a href="/studio" className="hover:text-white">Studio</a></li>
            <li><a href="#features" className="hover:text-white">Features</a></li>
            <li><a href="#compare" className="hover:text-white">Compare with CutAI</a></li>
            <li><a href="#faq" className="hover:text-white">FAQ</a></li>
          </ul>
        </div>
        <div className="text-sm">
          <div className="text-zinc-400 font-semibold mb-3">Open source</div>
          <ul className="space-y-2 text-zinc-500">
            <li>
              <a
                href="https://github.com/purneshwar-01/zerocut"
                target="_blank"
                rel="noreferrer"
                className="hover:text-white"
              >
                GitHub — purneshwar-01/zerocut
              </a>
            </li>
            <li>MIT License</li>
            <li>Built with Next.js, Web Audio, Whisper &amp; ffmpeg.wasm</li>
          </ul>
        </div>
      </div>
      <div className="max-w-6xl mx-auto mt-12 pt-6 border-t border-line text-xs text-zinc-600 flex flex-wrap gap-3 justify-between">
        <span>© {new Date().getFullYear()} ZeroCut · MIT</span>
        <span>Independent project. Not affiliated with CutAI / usecutai.com.</span>
      </div>
    </footer>
  );
}

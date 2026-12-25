import { Link } from "react-router-dom";

/* Paper & Ink themed 404 — "this page got cut." */
export default function NotFound() {
  return (
    <main className="min-h-screen bg-paper text-ink px-5 flex items-center justify-center">
      <div className="max-w-xl w-full text-center py-24">
        <div className="inline-flex items-center gap-2.5 tag px-4 py-2 text-[13px] mb-8">
          <span className="w-2.5 h-2.5 rounded-full bg-cut" />
          error 404 · region not found
        </div>
        <h1 className="font-display font-extrabold leading-[0.95] text-[5rem] sm:text-[7rem] tracking-tight">
          4<span className="text-brand">0</span>4
        </h1>
        <p className="mt-6 text-dune-600 text-lg md:text-xl leading-relaxed max-w-md mx-auto">
          This page landed on the cutting-room floor. Nothing here — but your raw
          video is still waiting to become a tight cut.
        </p>
        <div className="mt-10 flex flex-wrap items-center justify-center gap-5">
          <Link to="/studio" className="btn btn-primary px-8 py-4 text-base">
            Open Studio
          </Link>
          <Link to="/" className="btn btn-ghost px-8 py-4 text-base">
            Back home
          </Link>
        </div>
        <div className="mt-14 card-ink px-6 py-5 inline-block text-left">
          <div className="font-mono text-[11px] font-bold uppercase tracking-widest text-dune-500 mb-1.5">
            timeline
          </div>
          <div className="font-mono text-sm text-dune-600">
            <span className="text-keep">▓▓▓ kept /</span>
            <span className="text-cut bg-cut/10 px-1">▒▒▒ this page (cut) ▒▒▒</span>
            <span className="text-keep">/ kept ▓▓▓</span>
          </div>
        </div>
      </div>
    </main>
  );
}

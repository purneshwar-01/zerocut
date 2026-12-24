const ITEMS = [
  "auto silence cut",
  "filler-word removal",
  "retake detection",
  "highlights finder",
  "auto captions",
  "real MP4 export",
  "SRT + VTT sidecar",
  "batch queue",
  "9:16 · 1:1 · 16:9",
  "nothing uploaded",
];

function Row() {
  return (
    <div className="marquee-track">
      {ITEMS.map((t) => (
        <span key={t} className="flex items-center font-mono font-semibold uppercase tracking-widest text-sm text-cream whitespace-nowrap">
          <span className="px-5">{t}</span>
          <span className="text-accent" aria-hidden="true">//</span>
        </span>
      ))}
    </div>
  );
}

export default function Marquee() {
  return (
    <div className="marquee bg-ink border-y-2 border-ink py-4" aria-hidden="true">
      <Row />
      <Row />
    </div>
  );
}

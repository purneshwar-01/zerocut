const ITEMS = [
  "auto silence cut",
  "AI retake removal",
  "EN · HI · Hinglish captions",
  "auto punch-in zooms",
  "3s hook banner",
  "Audio Studio polish",
  "WebCodecs MP4 export",
  "privacy-first editing",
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

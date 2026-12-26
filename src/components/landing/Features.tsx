const FEATURES = [
  ["AI Magic Cut", "One click strips dead air, English & Hinglish fillers, and earlier retakes — keeping only your last confident take."],
  ["Kinetic word captions", "Word-by-word animated captions in Clean, Karaoke, Pop & Minimal styles with full English, Hindi, and Hinglish support."],
  ["Text-based editing", "Click any word to seek, Shift+select phrases to cut with Delete, or click struck-through words to restore in 1 click."],
  ["One-click preset vibes", "Switch instantly between Clean Creator, Fast Hormozi, Podcast Chill, and UGC Ad — 0 repeat API calls."],
  ["Auto zooms & 3s hook", "Smooth ease-in/out punch-in zooms, an editable 3-second top hook banner, and toggleable Reels/Shorts safe-zone guides."],
  ["Audio Studio", "1-click Voice Polish (80 Hz HPF, compressor, -14 LUFS), copyright-free mood music with -22 dB auto-ducking, and auto SFX."],
  ["Smart auto-reframe", "Instant Original, 9:16, 1:1, or 16:9 crop with manual horizontal focus offset and live 1:1 export preview."],
  ["Copy Pack & Brand Kit", "Post-export growth pack with 3 viral titles, caption, and hashtags — plus custom accent color, font weight, and Pro watermark toggle."],
  ["WebCodecs MP4 export", "Fast browser-native CFR 30fps MP4 encoding with 5–10 ms micro-crossfades, OPFS low-RAM streaming, and ffmpeg.wasm fallback."],
  ["Local silence & B-Roll mode", "Adaptive silence cutter with 40–60 ms padding plus automatic beat/energy pacing for silent or B-Roll clips."],
  ["SRT / VTT export", "Cut-aware subtitle sidecar files shifted accurately to match your edited timeline with zero progressive drift."],
  ["Privacy-first architecture", "Your raw video stays on your device. Only compact 16 kHz audio (max 15 MB) is transiently processed during AI Magic Cut."],
];

export default function Features() {
  return (
    <section id="features" className="py-28 px-5 bg-paper">
      <div className="max-w-6xl mx-auto">
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">Features</div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            Everything pro creators need
            <br />
            <span className="text-dune-500">— without the monthly tax.</span>
          </h2>
        </div>
        <div className="mt-16 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {FEATURES.map(([t, d]) => (
            <div key={t} className="card-ink p-6">
              <div className="flex items-center gap-3 mb-3">
                <span className="w-3 h-3 bg-brand shrink-0 rounded-[3px]" aria-hidden="true" />
                <h3 className="font-display font-bold text-lg">{t}</h3>
              </div>
              <p className="text-dune-600 text-[15px] leading-relaxed">{d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

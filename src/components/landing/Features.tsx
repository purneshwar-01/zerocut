const FEATURES = [
  ["AI Magic Cut", "One click strips dead air, filler words, and earlier retakes — keeping only your sharpest, most confident take."],
  ["Kinetic word captions", "Animated word-by-word multilingual captions in Clean, Karaoke, Pop & Minimal styles that keep viewers watching."],
  ["Text-based editing", "Click any word to seek, Shift+select phrases to cut, or click struck-through words to restore in 1 click."],
  ["One-click preset vibes", "Switch instantly between Clean Creator, Fast Hormozi, Podcast Chill, and UGC Ad to match any format."],
  ["Auto zooms & 3s hook", "Smooth punch-in zooms, an editable 3-second top hook banner, and toggleable Reels/Shorts safe-zone guides."],
  ["Studio Audio", "1-click voice polish, copyright-free mood music with smooth auto-ducking during speech, and synced SFX cues."],
  ["Smart auto-reframe", "Instant Original, 9:16, 1:1, or 16:9 crop with manual horizontal focus offset and live preview."],
  ["Copy Pack & Brand Kit", "Post-export growth pack with 3 viral titles, caption, and hashtags — plus custom accent colors and Pro watermark-off."],
  ["Fast MP4 export", "Smooth 30fps MP4 exports with seamless audio crossfades across every cut and crisp subtitle overlays."],
  ["Smart pacing & B-Roll mode", "Natural-pause-safe silence cutting plus automatic energy-based pacing for silent or B-Roll clips."],
  ["SRT / VTT export", "Cut-aware subtitle sidecar files timed precisely to your edited video for YouTube, Instagram, or TikTok."],
  ["Privacy-first by design", "Your raw video stays on your device — no bloated cloud uploads or waiting in slow render queues."],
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

const FEATURES = [
  ["Auto Cut", "One click removes long pauses and dead air using adaptive audio-energy detection. Tune sensitivity, minimum silence and padding live."],
  ["Filler-word removal", "Whisper transcription runs in your browser; “um”, “uh”, “erm” and custom fillers get flagged and cut out."],
  ["Retake detection", "Says the same sentence twice? ZeroCut spots repeated phrasing and keeps the last take, cutting the first."],
  ["Highlights finder", "Scores every segment by speech density and energy, then builds a short “best of” cut at your target length — 15s, 30s, 60s or more."],
  ["Auto captions", "Word-grouped caption cues from the transcript, editable text and timings."],
  ["Caption studio", "Four styles — Clean, Karaoke, Pop, Minimal — with size and position control, burned into the export when supported, or as an SRT sidecar."],
  ["Real timeline", "Waveform view with kept/cut regions color-coded. Click to seek, drag to cut, double-click to un-cut, micro jump-cuts at the playhead."],
  ["Live preview of the edit", "Play the video with cuts applied — it jumps cleanly over removed regions. Watch before you export."],
  ["Batch queue", "Queue many videos. ZeroCut analyzes them one by one and notifies you when each is ready."],
  ["Aspect-ratio export", "Crop to 9:16, 1:1 or 16:9 at export time — center-cropped, exact."],
  ["Project library", "Every project auto-saves to your browser (IndexedDB). Reopen and keep editing. Export/import project JSON."],
  ["Keyboard-first", "Space, arrows, C, D, Z — cut and review without touching the mouse."],
  ["SRT / VTT export", "Caption sidecar files with cut-aware time shifting for YouTube, Instagram or any platform."],
  ["Private by design", "No account, no upload, no tracking of your media. Files are processed locally and stay local."],
];

export default function Features() {
  return (
    <section id="features" className="py-28 px-5 bg-paper">
      <div className="max-w-6xl mx-auto">
        <div className="text-center">
          <div className="font-mono text-sm font-bold uppercase tracking-[0.25em] text-brand mb-4">Features</div>
          <h2 className="font-display font-extrabold tracking-tight leading-[1.02] text-4xl md:text-6xl">
            Everything CutAI does.
            <br />
            <span className="text-dune-500">Plus the stuff it charges for.</span>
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

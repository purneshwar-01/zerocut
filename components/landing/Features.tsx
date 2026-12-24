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
    <section id="features" className="py-24 px-5 bg-panel/40">
      <div className="max-w-6xl mx-auto">
        <h2 className="text-3xl md:text-5xl font-extrabold tracking-tight text-center">
          Everything CutAI does.
          <br />
          <span className="text-zinc-500">Plus the stuff it charges for.</span>
        </h2>
        <div className="mt-14 grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {FEATURES.map(([t, d]) => (
            <div key={t} className="card p-6">
              <h3 className="font-bold mb-2 flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-gradient-to-r from-accent to-accent2 inline-block" />
                {t}
              </h3>
              <p className="text-zinc-400 text-sm leading-relaxed">{d}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

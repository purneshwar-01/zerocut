# ZeroCut

**AI video editing, ₹0 forever.** ZeroCut turns raw talking videos into tight, postable cuts — removing silences, filler words and retakes — entirely in your browser.

Inspired by CutAI (usecutai.com), rebuilt as a free, open-source, cross-platform web app. No servers, no accounts, no watermarks, no limits.

## Why it's free

Every heavy operation runs **on your device** inside the browser:

| Engine | Technology | What it does |
| --- | --- | --- |
| Silence detection | Web Audio API + adaptive RMS analysis | Finds dead air, long pauses |
| Transcription | OpenAI Whisper via transformers.js (in-browser) | Text + timestamps for fillers/retakes/captions |
| Retake & filler detection | Text-similarity (Jaccard) on transcript | Flags repeated takes, "um/uh/erm" |
| Export | ffmpeg.wasm (H.264 + AAC) | Real MP4 with precise cuts |

Zero compute cost = zero price.

## Features

- **Auto Cut** — one click removes dead air; live sensitivity / min-silence / padding sliders
- **Filler-word removal** — customizable filler list, flagged straight from the transcript
- **Retake detection** — keeps the last take, cuts the first
- **Highlights finder** — speech density + energy scoring; build a 15s / 30s / 60s / 90s best-of cut
- **Auto captions + Caption Studio** — 4 styles (Clean / Karaoke / Pop / Minimal), editable cues, size & position
- **Real timeline** — waveform, color-coded kept/cut regions, drag-to-cut, double-click to un-cut, jump cuts
- **Cut-aware preview** — watches only the kept segments, shows output timecode
- **Export** — exact MP4 (re-encode) or fast MP4 (stream copy), 9:16 / 1:1 / 16:9 crop, burned captions when supported, SRT/VTT sidecar with cut-shifted timings
- **Project library** — autosaves to IndexedDB, reopen anytime, portable project JSON
- **Batch queue** — analyze many videos on-device with desktop notifications
- **Keyboard-first** — Space, ←/→, Shift+←/→, C (preview), D (jump cut), Z (undo)

## Privacy

Your video is never uploaded — there is no upload endpoint. Files are read locally, processed in memory, and written back locally. Whisper models download to your browser cache on first use.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
```

Best experience: Chrome or Edge. Export is happiest with clips under ~300 MB / 10–15 min (browser memory limits); use Fast mode for longer drafts.

## Project structure

```
app/                  # landing page + studio route
components/landing/   # marketing site (hero, features, comparison, FAQ)
components/studio/    # studio shell, player, timeline, side panel
lib/audio.ts          # decode + RMS + adaptive silence detection
lib/cuts.ts           # cut model, keeps, highlights, retake detection
lib/transcript.ts     # Whisper pipeline, caption cues, SRT/VTT
lib/ffmpeg.ts         # ffmpeg.wasm export engine
lib/db.ts             # IndexedDB project store
```

## Roadmap

- [ ] Silence → speed-ramp (2x instead of cut)
- [ ] Per-word karaoke captions
- [ ] B-roll / image overlay track
- [ ] WebM realtime capture export with live overlays
- [ ] PWA offline mode

## License

MIT — free for personal and commercial use.

> Independent project. Not affiliated with CutAI / usecutai.com.

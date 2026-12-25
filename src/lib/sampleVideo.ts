/* "Try Sample Raw Video" support.
   1) Fetch the bundled /samples/sample-raw.mp4 (small talking-head-style demo
      with alternating speech + silence so the silence cutter has something to find).
   2) If the file is missing (or we're offline), generate a clean demo clip
      in-browser: Canvas animation + WebAudio speech-like bursts via MediaRecorder. */

const SAMPLE_BURSTS: [number, number][] = [
  [0.4, 2.6],
  [4.0, 5.8],
  [7.4, 9.8],
  [11.6, 13.4],
  [14.8, 17.0],
  [18.2, 20.0],
];

export function isSpeakingAt(t: number): boolean {
  return SAMPLE_BURSTS.some(([a, b]) => t >= a && t < b);
}

export async function getSampleVideo(): Promise<File> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}samples/sample-raw.mp4`);
    if (res.ok) {
      const blob = await res.blob();
      if (blob.size > 10_000) {
        return new File([blob], "zerocut-sample.mp4", { type: "video/mp4" });
      }
    }
  } catch {
    /* offline or file missing -> fall through to generator */
  }
  return generateSampleVideo();
}

function pickRecorderMime(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = [
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm",
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m));
}

/* Generates a ~21s 640x360 demo clip: "speaker" animation with a mouth that
   moves during speech bursts, dead air between bursts, and a running timecode. */
async function generateSampleVideo(): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 360;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported in this browser");

  const mime = pickRecorderMime();
  if (!mime) throw new Error("MediaRecorder not supported in this browser");

  // audio: speech-like tone bursts (silence in between) — perfect for the cutter
  const AC: typeof AudioContext =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ac = new AC();
  const dest = ac.createMediaStreamDestination();

  for (const [a, b] of SAMPLE_BURSTS) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(120 + Math.random() * 90, ac.currentTime + a);
    osc.frequency.setValueAtTime(150 + Math.random() * 90, ac.currentTime + b - 0.4);
    osc.connect(gain);
    gain.connect(dest);
    const t0 = ac.currentTime + a;
    const t1 = ac.currentTime + b;
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(0.32, t0 + 0.18);
    gain.gain.setValueAtTime(0.32, t1 - 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);
    osc.start(t0);
    osc.stop(t1 + 0.05);
  }

  const stream = canvas.captureStream(15);
  dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));

  const chunks: Blob[] = [];
  const rec = new MediaRecorder(stream, { mimeType: mime });
  rec.ondataavailable = (e) => {
    if (e.data.size) chunks.push(e.data);
  };
  const stopped = new Promise<void>((res) => {
    rec.onstop = () => res();
  });

  rec.start();
  const t0 = performance.now();
  const DURATION = 21;

  await new Promise<void>((res) => {
    const draw = () => {
      const t = (performance.now() - t0) / 1000;
      // paper & ink backdrop
      ctx.fillStyle = "#171410";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.strokeStyle = "#2e2a21";
      ctx.lineWidth = 1;
      for (let gx = 0; gx < canvas.width; gx += 48) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, canvas.height);
        ctx.stroke();
      }
      for (let gy = 0; gy < canvas.height; gy += 48) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(canvas.width, gy);
        ctx.stroke();
      }
      // speaker head
      const speaking = isSpeakingAt(t);
      const cx = 320;
      const cy = 150;
      ctx.fillStyle = "#e7e1cf";
      ctx.beginPath();
      ctx.arc(cx, cy, 64, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#171410";
      ctx.beginPath();
      ctx.arc(cx - 22, cy - 14, 6, 0, Math.PI * 2);
      ctx.arc(cx + 22, cy - 14, 6, 0, Math.PI * 2);
      ctx.fill();
      // mouth animates while "speaking"
      const open = speaking ? 8 + Math.abs(Math.sin(t * 12)) * 16 : 2;
      ctx.fillStyle = "#171410";
      ctx.beginPath();
      ctx.ellipse(cx, cy + 26, 18, open, 0, 0, Math.PI * 2);
      ctx.fill();
      // speech bubble indicator
      ctx.fillStyle = speaking ? "#ff5a1f" : "#43a55c";
      ctx.fillRect(40, 40, speaking ? 170 : 130, 34);
      ctx.fillStyle = "#171410";
      ctx.font = "bold 18px monospace";
      ctx.fillText(speaking ? "TALKING…" : "silence", 52, 63);
      // timecode
      ctx.fillStyle = "#e8a33d";
      ctx.font = "bold 26px monospace";
      const tc = `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, "0")}.${String(
        Math.floor((t % 1) * 10)
      )}`;
      ctx.fillText(tc, 260, 320);
      ctx.fillStyle = "#7d745f";
      ctx.font = "14px monospace";
      ctx.fillText("ZeroCut sample recording", 250, 340);

      if (t >= DURATION) {
        res();
        return;
      }
      requestAnimationFrame(draw);
    };
    requestAnimationFrame(draw);
  });

  rec.stop();
  await stopped;
  void ac.close();

  const blob = new Blob(chunks, { type: mime.split(";")[0] });
  return new File([blob], "zerocut-sample.webm", { type: blob.type || "video/webm" });
}

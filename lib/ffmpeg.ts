/* Export engine: ffmpeg.wasm loaded from CDN at runtime.
   - Exact mode: re-encode (libx264) with per-segment seeks + concat filter -> precise cuts
   - Fast mode: concat demuxer with inpoint/outpoint + stream copy -> instant, keyframe-snapped
   - Burned captions via drawtext when the core supports freetype (auto-detected)
   - SRT sidecar always available. */

const FF_VER = "0.12.15";
const CORE_VER = "0.12.10";
const BASE = `https://unpkg.com/@ffmpeg/ffmpeg@${FF_VER}/dist/umd`;
const CORE = `https://unpkg.com/@ffmpeg/core@${CORE_VER}/dist/umd`;

interface FFmpegLike {
  load(opts: Record<string, string>): Promise<boolean>;
  writeFile(path: string, data: Uint8Array | string): Promise<boolean>;
  readFile(path: string): Promise<Uint8Array | string>;
  deleteFile(path: string): Promise<boolean>;
  exec(args: string[]): Promise<number>;
  terminate(): void;
  on(event: string, cb: (data: { progress?: number; message?: string }) => void): void;
  off(event: string, cb: (data: { progress?: number; message?: string }) => void): void;
}

declare global {
  interface Window {
    FFmpegWASM?: { FFmpeg: new () => FFmpegLike };
    FFmpegUtil?: { fetchFile: (f: Blob | string) => Promise<Uint8Array>; toBlobURL: (u: string, t: string) => Promise<string> };
  }
}

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (document.querySelector(`script[src="${src}"]`)) return resolve();
    const s = document.createElement("script");
    s.src = src;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

let ff: FFmpegLike | null = null;
let freetypeOK: boolean | null = null;

async function getFFmpeg(onLog?: (m: string) => void): Promise<FFmpegLike> {
  if (ff) return ff;
  await loadScript(`${BASE}/ffmpeg.js`);
  await loadScript(`https://unpkg.com/@ffmpeg/util@0.12.2/dist/umd/index.js`);
  const FF = window.FFmpegWASM;
  const U = window.FFmpegUtil;
  if (!FF || !U) throw new Error("ffmpeg runtime not available");
  const inst = new FF.FFmpeg();
  inst.on("log", ({ message }) => onLog?.(message ?? ""));
  const coreURL = await U.toBlobURL(`${CORE}/ffmpeg-core.js`, "text/javascript");
  const wasmURL = await U.toBlobURL(`${CORE}/ffmpeg-core.wasm`, "application/wasm");
  await inst.load({ coreURL, wasmURL });
  ff = inst;
  return inst;
}

export function terminateFFmpeg(): void {
  try {
    ff?.terminate();
  } catch {
    /* noop */
  }
  ff = null;
}

const fetchFile = async (f: Blob | string): Promise<Uint8Array> => {
  const U = window.FFmpegUtil;
  if (U) return U.fetchFile(f);
  if (typeof f === "string") {
    const res = await fetch(f);
    return new Uint8Array(await res.arrayBuffer());
  }
  return new Uint8Array(await f.arrayBuffer());
};

/** Check (once) whether the loaded core supports drawtext (freetype). */
export async function supportsDrawtext(): Promise<boolean> {
  if (freetypeOK !== null) return freetypeOK;
  try {
    const inst = await getFFmpeg();
    await inst.writeFile("probe.png", new Uint8Array(0));
    await inst.exec([
      "-f", "lavfi", "-i", "color=black:s=64x64:d=0.2",
      "-vf", "drawtext=text=x",
      "-frames:v", "1", "probe_out.png",
    ]);
    freetypeOK = true;
  } catch {
    freetypeOK = false;
  }
  return freetypeOK;
}

export interface ExportOptions {
  keeps: { start: number; end: number }[];
  ratio: "original" | "9:16" | "1:1" | "16:9";
  crf: number;
  fastMode: boolean;
  cues: { start: number; end: number; text: string }[];
  burnCaptions: boolean;
  captionPos: "bottom" | "center" | "top";
  captionSizePct: number; // % of video height
}

export interface ExportResult {
  blob: Blob;
  mime: string;
  usedFreetype: boolean;
}

export async function exportVideo(
  file: Blob,
  opts: ExportOptions,
  onProgress?: (pct: number, stage: string, log?: string) => void
): Promise<ExportResult> {
  const inst = await getFFmpeg((m) => onProgress?.(-1, "", m));
  onProgress?.(2, "Loading ffmpeg core…");
  const data = await fetchFile(file);
  await inst.writeFile("in.mp4", data);
  onProgress?.(8, "Writing input…");

  let outName = "out.mp4";
  const keeps = opts.keeps.filter((k) => k.end > k.start);

  // read real video dimensions for caption scaling / crop math
  const dims = await probeDims(file);
  const { w: vw, h: vh } = dims;

  if (opts.fastMode) {
    // concat demuxer + stream copy (fast, cuts snap to keyframes)
    let list = "";
    for (const k of keeps) {
      list += `file 'in.mp4'\n`;
      list += `inpoint ${k.start.toFixed(3)}\n`;
      list += `outpoint ${k.end.toFixed(3)}\n`;
    }
    await inst.writeFile("list.txt", list);
    const args = ["-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "-movflags", "+faststart", outName];
    let done = false;
    const prog = (p: { progress?: number }) => {
      if (typeof p.progress === "number") onProgress?.(8 + Math.round(p.progress * 90), "Cutting (fast mode)…");
      done = true;
    };
    inst.on("progress", prog);
    try {
      await inst.exec(args);
      done = true;
    } finally {
      inst.off("progress", prog);
      void done;
    }
  } else {
    // exact mode: re-encode with concat filter
    const n = keeps.length;
    const args: string[] = [];
    for (const k of keeps) {
      args.push("-ss", k.start.toFixed(3), "-t", (k.end - k.start).toFixed(3), "-i", "in.mp4");
    }
    let fc = keeps.map((_, i) => `[${i}:v][${i}:a]`).join("") + `concat=n=${n}:v=1:a=1[vc][ac]`;

    const crop = cropFilter(opts.ratio, vw, vh);
    let label = "vc";
    if (crop) {
      fc += `;[vc]${crop}[vcr]`;
      label = "vcr";
    }

    let burn = false;
    if (opts.burnCaptions && opts.cues.length > 0) {
      burn = await supportsDrawtext();
      if (burn) {
        const fontData = await fetchFont(inst);
        const dt: string[] = [];
        const fs = Math.max(14, Math.round((opts.captionSizePct / 100) * vh));
        let ci = 0;
        for (const cue of opts.cues.slice(0, 600)) {
          const name = `cue_${ci}.txt`;
          await inst.writeFile(name, cue.text);
          const pos = captionXY(opts.captionPos, vw, vh, fs);
          dt.push(
            `drawtext=fontfile=font.ttf:textfile=${name}:fontsize=${fs}:fontcolor=white:borderw=Math.max(2,${Math.round(fs / 14)}):bordercolor=black@0.85:x=${pos.x}:y=${pos.y}:enable='between(t,${cue.start.toFixed(2)},${cue.end.toFixed(2)})'`
          );
          ci++;
        }
        fc += `;[${label}]${dt.join(",")}[vout]`;
        label = "vout";
      }
    }

    args.push(
      "-filter_complex", fc,
      "-map", `[${label}]`, "-map", "[ac]",
      "-c:v", "libx264", "-preset", "veryfast", "-crf", String(opts.crf), "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "128k",
      "-movflags", "+faststart",
      outName
    );

    const total = keeps.reduce((a, k) => a + (k.end - k.start), 0);
    const prog = (p: { progress?: number }) => {
      if (typeof p.progress === "number" && isFinite(p.progress)) {
        const pct = Math.max(0, Math.min(100, p.progress * (total / Math.max(1, total))));
        onProgress?.(8 + Math.round(pct * 90), "Cutting & encoding (exact mode)…");
      }
    };
    inst.on("progress", prog);
    try {
      await inst.exec(args);
    } finally {
      inst.off("progress", prog);
    }
  }

  onProgress?.(96, "Reading output…");
  const out = (await inst.readFile(outName)) as Uint8Array;
  const blob = new Blob([out.slice().buffer as ArrayBuffer], { type: "video/mp4" });
  onProgress?.(100, "Done");
  try {
    await inst.deleteFile("in.mp4");
    await inst.deleteFile(outName);
  } catch {
    /* noop */
  }
  return { blob, mime: "video/mp4", usedFreetype: freetypeOK === true };
}

function captionXY(pos: "bottom" | "center" | "top", vw: number, vh: number, fs: number): { x: string; y: string } {
  const x = "(w-text_w)/2";
  if (pos === "top") return { x, y: `${Math.round(vh * 0.08)}` };
  if (pos === "center") return { x, y: `(h-text_h)/2` };
  return { x, y: `h-th-${Math.round(Math.max(24, fs * 0.9))}` };
}

function cropFilter(ratio: ExportOptions["ratio"], vw: number, vh: number): string | null {
  if (ratio === "original") return null;
  const r = ratio === "9:16" ? 9 / 16 : ratio === "1:1" ? 1 : 16 / 9;
  let w = vw, h = vh;
  if (vw / vh > r) { w = Math.floor(vh * r); h = vh; } else { w = vw; h = Math.floor(vw / r); }
  w -= w % 2; h -= h % 2;
  const x = Math.floor((vw - w) / 2);
  const y = Math.floor((vh - h) / 2);
  return `crop=${w}:${h}:${x}:${y}`;
}

async function fetchFont(inst: FFmpegLike): Promise<boolean> {
  try {
    // check if font already written
    const existing = await inst.readFile("font.ttf").catch(() => null);
    if (existing && (existing as Uint8Array).length > 1000) return true;
    const res = await fetch("https://cdn.jsdelivr.net/npm/@expo-google-fonts/inter/Inter_400Regular.ttf");
    if (!res.ok) return false;
    const buf = new Uint8Array(await res.arrayBuffer());
    await inst.writeFile("font.ttf", buf);
    return true;
  } catch {
    return false;
  }
}

async function probeDims(file: Blob): Promise<{ w: number; h: number }> {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      resolve({ w: v.videoWidth || 1920, h: v.videoHeight || 1080 });
      URL.revokeObjectURL(v.src);
    };
    v.onerror = () => resolve({ w: 1920, h: 1080 });
    v.src = URL.createObjectURL(file);
  });
}

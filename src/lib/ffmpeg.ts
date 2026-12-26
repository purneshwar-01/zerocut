/* Fallback Export Engine: ffmpeg.wasm loaded from CDN at runtime.
   Used automatically when WebCodecs H.264/AAC encoding is unavailable.

   Phase 3 P0/P1 fixes applied:
   - Fixed borderw template interpolation (no literal "Math.max(...)" string)
   - Checks inst.exec() return code everywhere (including supportsDrawtext)
   - Shifts caption cues via shiftCuesForCuts before burn-in
   - Clamps progress strictly to 0..1
   - Deletes all temp virtual FS files (in.mp4, out.mp4, list.txt, cue_*.txt)
   - Single -i in.mp4 with trim/atrim/concat filter (no N parallel inputs!) */

import { shiftCuesForCuts } from "./transcript";
import { normalizeCaptionPos, type CaptionPos } from "./types";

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
    FFmpegUtil?: {
      fetchFile: (f: Blob | string) => Promise<Uint8Array>;
      toBlobURL: (u: string, t: string) => Promise<string>;
    };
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

/** Check (once) whether the loaded core supports drawtext (freetype) via exec exit code. */
export async function supportsDrawtext(): Promise<boolean> {
  if (freetypeOK !== null) return freetypeOK;
  try {
    const inst = await getFFmpeg();
    const code = await inst.exec([
      "-f", "lavfi", "-i", "color=black:s=64x64:d=0.2",
      "-vf", "drawtext=text=x",
      "-frames:v", "1", "probe_out.png",
    ]);
    freetypeOK = code === 0;
    await inst.deleteFile("probe_out.png").catch(() => {});
  } catch {
    freetypeOK = false;
  }
  return freetypeOK;
}

export interface ExportOptions {
  keeps: { start: number; end: number }[];
  cutsRemoved?: { start: number; end: number }[];
  ratio: "original" | "9:16" | "1:1" | "16:9";
  crf: number;
  fastMode: boolean;
  cues: { id?: string; start: number; end: number; text: string }[];
  burnCaptions: boolean;
  captionPos: CaptionPos | "bottom" | "center" | "top";
  captionSizePct: number; // % of video height
}

export interface ExportResult {
  blob: Blob;
  mime: string;
  usedFreetype: boolean;
}

function clamp01(v: number): number {
  if (!isFinite(v)) return 0;
  return Math.max(0, Math.min(1, v));
}

export async function exportVideo(
  file: Blob,
  opts: ExportOptions,
  onProgress?: (pct: number, stage: string, log?: string) => void
): Promise<ExportResult> {
  const inst = await getFFmpeg((m) => onProgress?.(-1, "", m));
  const tempFiles: string[] = [];
  const track = (name: string) => {
    tempFiles.push(name);
    return name;
  };

  onProgress?.(2, "Loading ffmpeg core…");
  const data = await fetchFile(file);
  const inName = track("in.mp4");
  const outName = track("out.mp4");
  await inst.writeFile(inName, data);
  onProgress?.(8, "Writing input…");

  const keeps = opts.keeps.filter((k) => k.end > k.start + 0.02);
  if (!keeps.length) {
    throw new Error("Nothing to export — all segments are cut");
  }

  const dims = await probeDims(file);
  const { w: vw, h: vh } = dims;

  try {
    if (opts.fastMode) {
      // concat demuxer + stream copy (fast, cuts snap to keyframes)
      let list = "";
      for (const k of keeps) {
        list += `file '${inName}'\n`;
        list += `inpoint ${k.start.toFixed(3)}\n`;
        list += `outpoint ${k.end.toFixed(3)}\n`;
      }
      const listName = track("list.txt");
      await inst.writeFile(listName, list);
      const args = [
        "-f", "concat", "-safe", "0", "-i", listName,
        "-c", "copy", "-movflags", "+faststart", outName,
      ];
      const prog = (p: { progress?: number }) => {
        if (typeof p.progress === "number") {
          onProgress?.(8 + Math.round(clamp01(p.progress) * 88), "Cutting (fast mode)…");
        }
      };
      inst.on("progress", prog);
      try {
        const code = await inst.exec(args);
        if (code !== 0) {
          throw new Error(`ffmpeg fast export failed (exit code ${code})`);
        }
      } finally {
        inst.off("progress", prog);
      }
    } else {
      // Exact mode: SINGLE -i in.mp4 with trim/atrim + concat filter (no N parallel inputs!)
      const parts: string[] = [];
      const concatInputs: string[] = [];

      if (keeps.length === 1) {
        const k = keeps[0];
        parts.push(`[0:v]trim=start=${k.start.toFixed(3)}:end=${k.end.toFixed(3)},setpts=PTS-STARTPTS[vc]`);
        parts.push(`[0:a]atrim=start=${k.start.toFixed(3)}:end=${k.end.toFixed(3)},asetpts=PTS-STARTPTS[ac]`);
      } else {
        for (let i = 0; i < keeps.length; i++) {
          const k = keeps[i];
          parts.push(`[0:v]trim=start=${k.start.toFixed(3)}:end=${k.end.toFixed(3)},setpts=PTS-STARTPTS[v${i}]`);
          parts.push(`[0:a]atrim=start=${k.start.toFixed(3)}:end=${k.end.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
          concatInputs.push(`[v${i}][a${i}]`);
        }
        parts.push(`${concatInputs.join("")}concat=n=${keeps.length}:v=1:a=1[vc][ac]`);
      }

      let label = "vc";
      const crop = cropFilter(opts.ratio, vw, vh);
      if (crop) {
        parts.push(`[${label}]${crop}[vcr]`);
        label = "vcr";
      }

      if (opts.burnCaptions && opts.cues.length > 0) {
        const burn = await supportsDrawtext();
        if (burn) {
          await fetchFont(inst);
          // Shift caption cues accurately onto exported timeline before burn-in
          const shiftedCues = shiftCuesForCuts(
            opts.cues.map((c, idx) => ({ id: c.id ?? String(idx), start: c.start, end: c.end, text: c.text })),
            opts.cutsRemoved ?? []
          );
          const dt: string[] = [];
          const fs = Math.max(14, Math.round((opts.captionSizePct / 100) * vh));
          const borderW = Math.max(2, Math.round(fs / 14));
          const pos = captionXY(opts.captionPos, vw, vh, fs);

          for (let ci = 0; ci < Math.min(shiftedCues.length, 600); ci++) {
            const cue = shiftedCues[ci];
            const cueName = track(`cue_${ci}.txt`);
            await inst.writeFile(cueName, cue.text);
            dt.push(
              `drawtext=fontfile=font.ttf:textfile=${cueName}:fontsize=${fs}:fontcolor=white:borderw=${borderW}:bordercolor=black@0.85:x=${pos.x}:y=${pos.y}:enable='between(t,${cue.start.toFixed(2)},${cue.end.toFixed(2)})'`
            );
          }
          if (dt.length > 0) {
            parts.push(`[${label}]${dt.join(",")}[vout]`);
            label = "vout";
          }
        }
      }

      const args = [
        "-i", inName,
        "-filter_complex", parts.join(";"),
        "-map", `[${label}]`, "-map", "[ac]",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", String(opts.crf), "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k",
        "-movflags", "+faststart",
        outName,
      ];

      const prog = (p: { progress?: number }) => {
        if (typeof p.progress === "number") {
          onProgress?.(8 + Math.round(clamp01(p.progress) * 88), "Cutting & encoding (ffmpeg fallback)…");
        }
      };
      inst.on("progress", prog);
      try {
        const code = await inst.exec(args);
        if (code !== 0) {
          throw new Error(`ffmpeg export failed (exit code ${code})`);
        }
      } finally {
        inst.off("progress", prog);
      }
    }

    onProgress?.(96, "Reading output…");
    const out = (await inst.readFile(outName)) as Uint8Array;
    const blob = new Blob([out.slice().buffer as ArrayBuffer], { type: "video/mp4" });
    onProgress?.(100, "Done");
    return { blob, mime: "video/mp4", usedFreetype: freetypeOK === true };
  } finally {
    // Always clean up every temporary file in the virtual filesystem
    for (const f of tempFiles) {
      try {
        await inst.deleteFile(f);
      } catch {
        /* noop */
      }
    }
  }
}

function captionXY(
  pos: CaptionPos | "bottom" | "center" | "top",
  vw: number,
  vh: number,
  fs: number
): { x: string; y: string } {
  const c = normalizeCaptionPos(pos);
  const yPx = Math.max(Math.round(fs * 0.6), Math.min(Math.round(vh - fs * 1.1), Math.round(vh * c.y - fs * 0.5)));
  const xPx = Math.max(0, Math.round(vw * c.x));
  return { x: `max(12,min(w-text_w-12,${xPx}-text_w/2))`, y: `${yPx}` };
}

function cropFilter(ratio: ExportOptions["ratio"], vw: number, vh: number): string | null {
  if (ratio === "original") return null;
  const r = ratio === "9:16" ? 9 / 16 : ratio === "1:1" ? 1 : 16 / 9;
  let w = vw;
  let h = vh;
  if (vw / vh > r) {
    w = Math.floor(vh * r);
    h = vh;
  } else {
    w = vw;
    h = Math.floor(vw / r);
  }
  w -= w % 2;
  h -= h % 2;
  const x = Math.floor((vw - w) / 2);
  const y = Math.floor((vh - h) / 2);
  return `crop=${w}:${h}:${x}:${y}`;
}

async function fetchFont(inst: FFmpegLike): Promise<boolean> {
  try {
    const existing = await inst.readFile("font.ttf").catch(() => null);
    if (existing && (existing as Uint8Array).length > 1000) return true;
    const res = await fetch(
      "https://cdn.jsdelivr.net/npm/@expo-google-fonts/inter/Inter_400Regular.ttf"
    );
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
    const url = URL.createObjectURL(file);
    v.preload = "metadata";
    v.onloadedmetadata = () => {
      resolve({ w: v.videoWidth || 1280, h: v.videoHeight || 720 });
      URL.revokeObjectURL(url);
    };
    v.onerror = () => {
      resolve({ w: 1280, h: 720 });
      URL.revokeObjectURL(url);
    };
    v.src = url;
  });
}

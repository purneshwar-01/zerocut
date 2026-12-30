/* Fast Streaming Audio-Only Extractor (ZeroCut V3.1.2).
   - Fast Path (MP4/MOV): slice-reads ONLY container metadata + compressed audio track
     (typically < 5 MB even for a 300 MB video!), decodes via hardware/native WebCodecs
     AudioDecoder, and downsamples on-the-fly directly into 16 kHz mono Float32Array.
   - Fallback Path (WebM / fragmented MP4 / unsupported codec): AudioContext.decodeAudioData()
     with direct fast JS linear downsampling (never slow OfflineAudioContext.startRendering()).
   - Zero new npm dependencies. */

import { preprocessNoisySpeech } from "./audioExtract";

export const TARGET_SR = 16000;

export interface FastAudioResult {
  pcm: Float32Array;
  durationSec: number;
  method: "webcodecs_demux" | "fast_fallback";
  elapsedMs: number;
}

/* Single-entry in-memory PCM cache + in-flight dedup so telemetry and STT
   chunk slicing never decode the same file twice. */
let cachedKey: string | null = null;
let cachedResult: FastAudioResult | null = null;
let inflightKey: string | null = null;
let inflightPromise: Promise<FastAudioResult> | null = null;

function fileCacheKey(file: Pick<File, "name" | "size" | "lastModified">): string {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

export function clearFastAudioCache(): void {
  cachedKey = null;
  cachedResult = null;
  inflightKey = null;
  inflightPromise = null;
}

export async function getOrExtractFastAudio16kMono(
  file: File,
  extractor: (f: File) => Promise<FastAudioResult> = extractFastAudio16kMono
): Promise<FastAudioResult> {
  const key = fileCacheKey(file);
  if (cachedKey === key && cachedResult) {
    return cachedResult;
  }
  if (inflightKey === key && inflightPromise) {
    return inflightPromise;
  }
  const promise = extractor(file)
    .then((res) => {
      cachedKey = key;
      cachedResult = res;
      return res;
    })
    .finally(() => {
      if (inflightKey === key) {
        inflightKey = null;
        inflightPromise = null;
      }
    });
  inflightKey = key;
  inflightPromise = promise;
  return promise;
}

interface Mp4Box {
  type: string;
  start: number;
  dataStart: number;
  end: number;
}

interface Mp4AudioTrack {
  codec: string;
  sampleRate: number;
  channels: number;
  description?: Uint8Array;
  timescale: number;
  durationSec: number;
  samples: Array<{ offset: number; size: number; timestampUs: number; durationUs: number }>;
}

function readAscii(view: DataView, off: number, len: number): string {
  let s = "";
  for (let i = 0; i < len && off + i < view.byteLength; i++) {
    s += String.fromCharCode(view.getUint8(off + i));
  }
  return s;
}

function iterBoxes(buf: ArrayBuffer, start = 0, end = buf.byteLength): Mp4Box[] {
  const view = new DataView(buf);
  const out: Mp4Box[] = [];
  let pos = start;
  while (pos + 8 <= end) {
    let size = view.getUint32(pos, false);
    const type = readAscii(view, pos + 4, 4);
    let hdr = 8;
    if (size === 1) {
      if (pos + 16 > end) break;
      const hi = view.getUint32(pos + 8, false);
      const lo = view.getUint32(pos + 12, false);
      size = hi * 0x100000000 + lo;
      hdr = 16;
    } else if (size === 0) {
      size = end - pos;
    }
    if (size < hdr || pos + size > end) break;
    out.push({ type, start: pos, dataStart: pos + hdr, end: pos + size });
    pos += size;
  }
  return out;
}

function findBox(buf: ArrayBuffer, start: number, end: number, type: string): Mp4Box | null {
  for (const b of iterBoxes(buf, start, end)) {
    if (b.type === type) return b;
  }
  return null;
}

function readEsdsAudioSpecificConfig(buf: ArrayBuffer, start: number, end: number): Uint8Array | undefined {
  const u8 = new Uint8Array(buf, start, Math.max(0, end - start));
  // esds: 4-byte version/flags, then MP4 descriptors. DecoderSpecificInfo tag is 0x05.
  let pos = 4;
  const readLen = (): number => {
    let len = 0;
    for (let i = 0; i < 4 && pos < u8.length; i++) {
      const b = u8[pos++];
      len = (len << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return len;
  };
  while (pos < u8.length) {
    const tag = u8[pos++];
    const len = readLen();
    if (tag === 0x03) {
      // ES_Descriptor: skip 2-byte ES_ID + 1-byte flags (+ optional fields)
      if (pos + 3 > u8.length) return undefined;
      const flags = u8[pos + 2];
      pos += 3;
      if (flags & 0x80) pos += 2;
      if (flags & 0x40) pos += 1 + (u8[pos] ?? 0);
      if (flags & 0x20) pos += 2;
    } else if (tag === 0x04) {
      // DecoderConfigDescriptor: skip 13 bytes to reach child tag 0x05
      pos += 13;
    } else if (tag === 0x05) {
      if (pos + len > u8.length || len <= 0) return undefined;
      return u8.slice(pos, pos + len);
    } else {
      pos += len;
    }
  }
  return undefined;
}

async function readMoovBuffer(file: Blob): Promise<ArrayBuffer | null> {
  let offset = 0;
  const hdrBuf = new Uint8Array(16);
  let steps = 0;
  while (offset + 8 <= file.size && steps++ < 64) {
    const slice = await file.slice(offset, Math.min(file.size, offset + 16)).arrayBuffer();
    if (slice.byteLength < 8) break;
    hdrBuf.set(new Uint8Array(slice), 0);
    const view = new DataView(slice);
    let size = view.getUint32(0, false);
    const type = readAscii(view, 4, 4);
    let hdr = 8;
    if (size === 1) {
      if (slice.byteLength < 16) break;
      const hi = view.getUint32(8, false);
      const lo = view.getUint32(12, false);
      size = hi * 0x100000000 + lo;
      hdr = 16;
    } else if (size === 0) {
      size = file.size - offset;
    }
    if (size < hdr || offset + size > file.size) break;
    if (type === "moov") {
      // Skip absurdly large moov (> 32 MB) and use fallback cleanly
      if (size > 32 * 1024 * 1024) return null;
      return file.slice(offset + hdr, offset + size).arrayBuffer();
    }
    offset += size;
  }
  return null;
}

function parseMp4AudioTrack(moov: ArrayBuffer): Mp4AudioTrack | null {
  // Reject fragmented MP4 (mvex present) -> fall back safely
  if (findBox(moov, 0, moov.byteLength, "mvex")) return null;
  const view = new DataView(moov);

  for (const trak of iterBoxes(moov)) {
    if (trak.type !== "trak") continue;
    const mdia = findBox(moov, trak.dataStart, trak.end, "mdia");
    if (!mdia) continue;
    const hdlr = findBox(moov, mdia.dataStart, mdia.end, "hdlr");
    if (!hdlr || hdlr.end - hdlr.dataStart < 12) continue;
    const handlerType = readAscii(view, hdlr.dataStart + 8, 4);
    if (handlerType !== "soun") continue;

    const mdhd = findBox(moov, mdia.dataStart, mdia.end, "mdhd");
    if (!mdhd) continue;
    const mdhdVer = view.getUint8(mdhd.dataStart);
    const timescale =
      mdhdVer === 1
        ? view.getUint32(mdhd.dataStart + 20, false)
        : view.getUint32(mdhd.dataStart + 12, false);
    const mdhdDur =
      mdhdVer === 1
        ? view.getUint32(mdhd.dataStart + 24, false) * 0x100000000 + view.getUint32(mdhd.dataStart + 28, false)
        : view.getUint32(mdhd.dataStart + 16, false);
    if (timescale <= 0) continue;

    const minf = findBox(moov, mdia.dataStart, mdia.end, "minf");
    if (!minf) continue;
    const stbl = findBox(moov, minf.dataStart, minf.end, "stbl");
    if (!stbl) continue;

    const stsd = findBox(moov, stbl.dataStart, stbl.end, "stsd");
    const stts = findBox(moov, stbl.dataStart, stbl.end, "stts");
    const stsc = findBox(moov, stbl.dataStart, stbl.end, "stsc");
    const stsz = findBox(moov, stbl.dataStart, stbl.end, "stsz");
    const stco = findBox(moov, stbl.dataStart, stbl.end, "stco");
    const co64 = findBox(moov, stbl.dataStart, stbl.end, "co64");
    if (!stsd || !stts || !stsc || !stsz || (!stco && !co64)) continue;

    const entryBox = iterBoxes(moov, stsd.dataStart + 8, stsd.end)[0];
    if (!entryBox) continue;
    const fmt = entryBox.type;
    let codec = "";
    let description: Uint8Array | undefined;
    let channels = 2;
    let sampleRate = 48000;

    if (entryBox.end - entryBox.dataStart >= 28) {
      channels = view.getUint16(entryBox.dataStart + 16, false) || 2;
      sampleRate = view.getUint32(entryBox.dataStart + 24, false) >>> 16 || 48000;
    }

    if (fmt === "mp4a") {
      const esds = findBox(moov, entryBox.dataStart + 28, entryBox.end, "esds");
      if (esds) {
        description = readEsdsAudioSpecificConfig(moov, esds.dataStart, esds.end);
      }
      // Standard AAC-LC descriptor string (also derive exact profile if AudioSpecificConfig present)
      const aot = description && description.length > 0 ? (description[0] >> 3) & 0x1f : 2;
      codec = aot === 5 ? "mp4a.40.5" : aot === 29 ? "mp4a.40.29" : "mp4a.40.2";
    } else if (fmt === "Opus") {
      codec = "opus";
      sampleRate = 48000;
    } else {
      continue;
    }

    // Parse chunk offsets (stco / co64)
    const chunkOffsets: number[] = [];
    if (stco) {
      const n = view.getUint32(stco.dataStart + 4, false);
      for (let i = 0; i < n; i++) chunkOffsets.push(view.getUint32(stco.dataStart + 8 + i * 4, false));
    } else if (co64) {
      const n = view.getUint32(co64.dataStart + 4, false);
      for (let i = 0; i < n; i++) {
        const hi = view.getUint32(co64.dataStart + 8 + i * 8, false);
        const lo = view.getUint32(co64.dataStart + 12 + i * 8, false);
        chunkOffsets.push(hi * 0x100000000 + lo);
      }
    }
    if (chunkOffsets.length === 0) continue;

    // Parse sample sizes (stsz)
    const fixedSize = view.getUint32(stsz.dataStart + 4, false);
    const sampleCount = view.getUint32(stsz.dataStart + 8, false);
    if (sampleCount === 0) continue;
    const sampleSizes = new Uint32Array(sampleCount);
    if (fixedSize > 0) sampleSizes.fill(fixedSize);
    else {
      for (let i = 0; i < sampleCount; i++) {
        sampleSizes[i] = view.getUint32(stsz.dataStart + 12 + i * 4, false);
      }
    }

    // Parse stts (sample durations)
    const sttsCount = view.getUint32(stts.dataStart + 4, false);
    const sttsEntries: Array<{ count: number; delta: number }> = [];
    for (let i = 0; i < sttsCount; i++) {
      sttsEntries.push({
        count: view.getUint32(stts.dataStart + 8 + i * 8, false),
        delta: view.getUint32(stts.dataStart + 12 + i * 8, false),
      });
    }

    // Parse stsc (sample-to-chunk)
    const stscCount = view.getUint32(stsc.dataStart + 4, false);
    const stscEntries: Array<{ firstChunk: number; spc: number }> = [];
    for (let i = 0; i < stscCount; i++) {
      stscEntries.push({
        firstChunk: view.getUint32(stsc.dataStart + 8 + i * 12, false),
        spc: view.getUint32(stsc.dataStart + 12 + i * 12, false),
      });
    }
    if (stscEntries.length === 0) continue;

    // Build exact sample table
    const samples: Mp4AudioTrack["samples"] = [];
    let sIdx = 0;
    let sttsIdx = 0;
    let sttsUsed = 0;
    let dts = 0;

    for (let c = 0; c < chunkOffsets.length && sIdx < sampleCount; c++) {
      const chunkNum = c + 1;
      let spc = stscEntries[0].spc;
      for (let e = 0; e < stscEntries.length; e++) {
        if (chunkNum >= stscEntries[e].firstChunk) spc = stscEntries[e].spc;
        else break;
      }
      let off = chunkOffsets[c];
      for (let j = 0; j < spc && sIdx < sampleCount; j++) {
        const size = sampleSizes[sIdx];
        const delta = sttsEntries[sttsIdx]?.delta ?? Math.round(timescale / 46.875);
        const tsUs = Math.round((dts / timescale) * 1_000_000);
        const durUs = Math.round((delta / timescale) * 1_000_000);
        samples.push({ offset: off, size, timestampUs: tsUs, durationUs: durUs });
        off += size;
        dts += delta;
        sIdx++;
        sttsUsed++;
        if (sttsIdx < sttsEntries.length && sttsUsed >= sttsEntries[sttsIdx].count) {
          sttsIdx++;
          sttsUsed = 0;
        }
      }
    }

    if (samples.length === 0) continue;
    return {
      codec,
      sampleRate,
      channels,
      description,
      timescale,
      durationSec: mdhdDur / timescale,
      samples,
    };
  }
  return null;
}

async function decodeViaWebCodecsDemux(file: Blob): Promise<{ pcm: Float32Array; durationSec: number } | null> {
  if (typeof AudioDecoder === "undefined" || typeof EncodedAudioChunk === "undefined") return null;
  const moov = await readMoovBuffer(file);
  if (!moov) return null;
  const track = parseMp4AudioTrack(moov);
  if (!track) return null;

  const cfg: AudioDecoderConfig = {
    codec: track.codec,
    sampleRate: track.sampleRate,
    numberOfChannels: track.channels,
    ...(track.description ? { description: track.description } : {}),
  };
  try {
    const sup = await AudioDecoder.isConfigSupported(cfg);
    if (!sup.supported) return null;
  } catch {
    return null;
  }

  // Pre-allocate exact 16 kHz mono output buffer (with 2% headroom)
  const estLen = Math.max(1, Math.ceil((track.durationSec + 0.5) * TARGET_SR));
  let out = new Float32Array(estLen);
  let writePos = 0;
  let srcPhase = 0;
  let decodeFailed = false;

  const decoder = new AudioDecoder({
    output: (ad) => {
      try {
        const frames = ad.numberOfFrames;
        const chans = ad.numberOfChannels;
        const sr = ad.sampleRate;
        const ratio = sr / TARGET_SR;
        const ch0 = new Float32Array(frames);
        const ch1 = chans > 1 ? new Float32Array(frames) : null;
        ad.copyTo(ch0, { planeIndex: 0, format: "f32-planar" });
        if (ch1) ad.copyTo(ch1, { planeIndex: 1, format: "f32-planar" });

        while (srcPhase < frames) {
          const i0 = Math.floor(srcPhase);
          const i1 = Math.min(frames - 1, i0 + 1);
          const frac = srcPhase - i0;
          const v0 = ch1 ? 0.5 * (ch0[i0] + ch1[i0]) : ch0[i0];
          const v1 = ch1 ? 0.5 * (ch0[i1] + ch1[i1]) : ch0[i1];
          if (writePos >= out.length) {
            const grown = new Float32Array(out.length * 2);
            grown.set(out);
            out = grown;
          }
          out[writePos++] = v0 + (v1 - v0) * frac;
          srcPhase += ratio;
        }
        srcPhase -= frames;
      } catch {
        decodeFailed = true;
      } finally {
        ad.close();
      }
    },
    error: () => {
      decodeFailed = true;
    },
  });

  try {
    decoder.configure(cfg);
    // Batch slice-reads in contiguous byte windows (~1 MB) so we read ONLY compressed audio (~1–5 MB total!)
    let idx = 0;
    while (idx < track.samples.length && !decodeFailed) {
      const batchStart = track.samples[idx].offset;
      let batchEnd = batchStart + track.samples[idx].size;
      let endIdx = idx + 1;
      while (
        endIdx < track.samples.length &&
        track.samples[endIdx].offset >= batchEnd &&
        track.samples[endIdx].offset - batchEnd <= 256 * 1024 &&
        track.samples[endIdx].offset + track.samples[endIdx].size - batchStart <= 2 * 1024 * 1024
      ) {
        batchEnd = track.samples[endIdx].offset + track.samples[endIdx].size;
        endIdx++;
      }
      const chunkBuf = new Uint8Array(await file.slice(batchStart, batchEnd).arrayBuffer());
      for (let k = idx; k < endIdx && !decodeFailed; k++) {
        const s = track.samples[k];
        const rel = s.offset - batchStart;
        const data = chunkBuf.subarray(rel, rel + s.size);
        decoder.decode(
          new EncodedAudioChunk({
            type: "key",
            timestamp: s.timestampUs,
            duration: s.durationUs,
            data,
          })
        );
        if (decoder.decodeQueueSize > 64) {
          await decoder.flush();
        }
      }
      idx = endIdx;
    }
    if (!decodeFailed) {
      await decoder.flush();
    }
  } catch {
    decodeFailed = true;
  } finally {
    try {
      if (decoder.state !== "closed") decoder.close();
    } catch {
      /* ignore */
    }
  }

  if (decodeFailed || writePos < TARGET_SR * 0.2) return null;
  const trimmed = out.subarray(0, writePos);
  return { pcm: new Float32Array(trimmed), durationSec: writePos / TARGET_SR };
}

/** Fast linear JS downsampler from any multi-channel AudioBuffer -> 16 kHz mono (zero OfflineAudioContext overhead!). */
export function fastDownsampleTo16kMono(decoded: AudioBuffer): Float32Array {
  const srcSr = decoded.sampleRate;
  const srcLen = decoded.length;
  const chans = decoded.numberOfChannels;
  const targetLen = Math.max(1, Math.round((srcLen * TARGET_SR) / Math.max(1, srcSr)));
  const out = new Float32Array(targetLen);
  const ratio = srcSr / TARGET_SR;
  const buffers: Float32Array[] = [];
  for (let c = 0; c < chans; c++) buffers.push(decoded.getChannelData(c));
  const invCh = 1 / Math.max(1, chans);

  for (let i = 0; i < targetLen; i++) {
    const pos = i * ratio;
    const i0 = Math.min(srcLen - 1, Math.floor(pos));
    const i1 = Math.min(srcLen - 1, i0 + 1);
    const frac = pos - i0;
    let v0 = 0;
    let v1 = 0;
    for (let c = 0; c < chans; c++) {
      v0 += buffers[c][i0];
      v1 += buffers[c][i1];
    }
    out[i] = (v0 + (v1 - v0) * frac) * invCh;
  }
  return out;
}

/**
 * Extract 16 kHz mono PCM Float32Array as fast as possible:
 * 1) Streaming MP4/MOV WebCodecs AudioDecoder demux (reads ONLY compressed audio!)
 * 2) Fast AudioContext.decodeAudioData() + direct JS linear downsampling fallback
 */
export async function extractFastAudio16kMono(file: File): Promise<FastAudioResult> {
  const t0 = performance.now();
  const isMp4Like =
    /\.(mp4|mov|m4v)$/i.test(file.name) ||
    file.type === "video/mp4" ||
    file.type === "video/quicktime";

  if (isMp4Like) {
    try {
      const fast = await decodeViaWebCodecsDemux(file);
      if (fast) {
        const cleaned = preprocessNoisySpeech(fast.pcm, TARGET_SR);
        return {
          pcm: cleaned,
          durationSec: fast.durationSec,
          method: "webcodecs_demux",
          elapsedMs: Math.round(performance.now() - t0),
        };
      }
    } catch {
      /* fall through cleanly */
    }
  }

  const AC: typeof AudioContext =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AC();
  let decoded: AudioBuffer;
  try {
    const raw = await file.arrayBuffer();
    decoded = await ctx.decodeAudioData(raw);
  } finally {
    void ctx.close();
  }
  const mono = fastDownsampleTo16kMono(decoded);
  const cleaned = preprocessNoisySpeech(mono, TARGET_SR);
  return {
    pcm: cleaned,
    durationSec: decoded.duration,
    method: "fast_fallback",
    elapsedMs: Math.round(performance.now() - t0),
  };
}

/* Client-Side SHA-256 Transcript Cache (ZeroCut V2.5).
   Caches sanitized Whisper words in IndexedDB (`zerocut_transcript_cache`),
   keyed by file metadata + first/last 64KB SHA-256 + captionLanguage.
   Capped at the last 15 videos so re-running AI Director costs 0 STT API calls. */

import type { AIWordTimestamp, CaptionLanguage } from "./types";

const DB_NAME = "zerocut_transcript_cache";
const STORE_NAME = "transcripts";
const DB_VERSION = 1;
const MAX_ENTRIES = 15;
const SLICE_BYTES = 64 * 1024;
export const TRANSCRIPT_CACHE_VERSION = "v4.3.4";

export interface CachedTranscriptRecord {
  key: string;
  text: string;
  language?: string;
  durationSec: number;
  words: AIWordTimestamp[];
  createdAt: number;
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  if (typeof crypto === "undefined" || !crypto.subtle) return "no-crypto";
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const arr = new Uint8Array(digest);
  let hex = "";
  for (let i = 0; i < arr.length; i++) {
    hex += arr[i].toString(16).padStart(2, "0");
  }
  return hex;
}

/** Fast deterministic cache key from file metadata + first/last 64KB SHA-256 + language. */
export async function computeTranscriptCacheKey(
  file: File,
  captionLanguage: CaptionLanguage
): Promise<string> {
  const head = await file.slice(0, Math.min(SLICE_BYTES, file.size)).arrayBuffer();
  const tailStart = Math.max(0, file.size - SLICE_BYTES);
  const tail =
    tailStart > 0 ? await file.slice(tailStart, file.size).arrayBuffer() : new ArrayBuffer(0);
  const combined = new Uint8Array(head.byteLength + tail.byteLength);
  combined.set(new Uint8Array(head), 0);
  combined.set(new Uint8Array(tail), head.byteLength);
  const hash = await sha256Hex(combined.buffer);
  return `${TRANSCRIPT_CACHE_VERSION}::${file.name}::${file.size}::${file.lastModified}::${captionLanguage}::${hash.slice(0, 24)}`;
}

export async function getCachedTranscript(
  key: string
): Promise<CachedTranscriptRecord | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => {
        const rec = req.result as CachedTranscriptRecord | undefined;
        resolve(rec && Array.isArray(rec.words) && rec.words.length > 0 ? rec : null);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

export async function saveCachedTranscript(record: CachedTranscriptRecord): Promise<void> {
  if (!record.key || !record.words.length) return;
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const rows = (allReq.result as CachedTranscriptRecord[]) ?? [];
        if (rows.length > MAX_ENTRIES) {
          rows.sort((a, b) => a.createdAt - b.createdAt);
          const toDelete = rows.slice(0, rows.length - MAX_ENTRIES);
          for (const old of toDelete) {
            store.delete(old.key);
          }
        }
      };
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

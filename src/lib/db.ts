/* Project library: IndexedDB persistence for projects, small video blobs,
   and local AI blueprint/transcript cache (prevents repeat API calls). */

import type { AIBlueprint, AIWordTimestamp, ProjectMeta, TranscriptSegment } from "./types";

const DB_NAME = "zerocut";
const DB_VER = 2;
const MAX_VIDEO_BLOB = 220 * 1024 * 1024; // keep videos under ~220MB locally

export interface AICacheEntry {
  key: string; // `${projectId}::${fingerprint}`
  projectId: string;
  fingerprint: string;
  provider: string;
  language?: string;
  audioSec: number;
  blueprint: AIBlueprint;
  transcript: TranscriptSegment[];
  words: AIWordTimestamp[];
  createdAt: number;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no idb"));
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
      if (!db.objectStoreNames.contains("ai_cache")) {
        const store = db.createObjectStore("ai_cache", { keyPath: "key" });
        store.createIndex("by_fingerprint", "fingerprint", { unique: false });
        store.createIndex("by_project", "projectId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveProject(p: ProjectMeta): Promise<void> {
  const db = await open();
  await tx(db, "projects", "readwrite", (s) => s.put(p));
}

export async function getProject(id: string): Promise<ProjectMeta | null> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const s = db.transaction("projects", "readonly").objectStore("projects");
    const r = s.get(id);
    r.onsuccess = () => resolve((r.result as ProjectMeta) ?? null);
    r.onerror = () => reject(r.error);
  });
}

export async function listProjects(): Promise<ProjectMeta[]> {
  const db = await open();
  const all = await new Promise<ProjectMeta[]>((resolve, reject) => {
    const s = db.transaction("projects", "readonly").objectStore("projects");
    const r = s.getAll();
    r.onsuccess = () => resolve(r.result as ProjectMeta[]);
    r.onerror = () => reject(r.error);
  });
  return all.sort((a, b) => b.updatedAt - a.updatedAt);
}

export async function deleteProject(id: string): Promise<void> {
  const db = await open();
  await tx(db, "projects", "readwrite", (s) => s.delete(id));
  await tx(db, "blobs", "readwrite", (s) => s.delete(id));
  await deleteAICacheByProject(id);
}

export async function saveVideo(id: string, blob: Blob): Promise<void> {
  if (blob.size > MAX_VIDEO_BLOB) return;
  const db = await open();
  await tx(db, "blobs", "readwrite", (s) => s.put(blob, id));
}

export async function getVideo(id: string): Promise<Blob | null> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const s = db.transaction("blobs", "readonly").objectStore("blobs");
    const r = s.get(id);
    r.onsuccess = () => resolve((r.result as Blob) ?? null);
    r.onerror = () => reject(r.error);
  });
}

/** Wipe all local IndexedDB projects, cached video blobs, and AI blueprints (account deletion). */
export async function clearLocalDatabase(): Promise<void> {
  try {
    const db = await open();
    for (const storeName of ["projects", "blobs", "ai_cache"]) {
      if (db.objectStoreNames.contains(storeName)) {
        await tx(db, storeName, "readwrite", (s) => s.clear());
      }
    }
  } catch {
    /* ignore if IDB unavailable */
  }
}

/* ---------- AI Blueprint & Transcript Cache ---------- */

export async function saveAICache(entry: Omit<AICacheEntry, "key">): Promise<void> {
  const db = await open();
  const full: AICacheEntry = { ...entry, key: `${entry.projectId}::${entry.fingerprint}` };
  await tx(db, "ai_cache", "readwrite", (s) => s.put(full));
}

export async function getAICache(
  projectId: string | null,
  fingerprint: string
): Promise<AICacheEntry | null> {
  const db = await open();
  if (projectId) {
    const exact = await new Promise<AICacheEntry | null>((resolve, reject) => {
      const s = db.transaction("ai_cache", "readonly").objectStore("ai_cache");
      const r = s.get(`${projectId}::${fingerprint}`);
      r.onsuccess = () => resolve((r.result as AICacheEntry) ?? null);
      r.onerror = () => reject(r.error);
    });
    if (exact) return exact;
  }
  // Fall back to fingerprint lookup so re-importing the same file hits cache with 0 API calls.
  return new Promise<AICacheEntry | null>((resolve, reject) => {
    const idx = db.transaction("ai_cache", "readonly").objectStore("ai_cache").index("by_fingerprint");
    const r = idx.getAll(fingerprint);
    r.onsuccess = () => {
      const rows = (r.result as AICacheEntry[]) ?? [];
      if (!rows.length) return resolve(null);
      rows.sort((a, b) => b.createdAt - a.createdAt);
      resolve(rows[0]);
    };
    r.onerror = () => reject(r.error);
  });
}

async function deleteAICacheByProject(projectId: string): Promise<void> {
  try {
    const db = await open();
    const keys = await new Promise<IDBValidKey[]>((resolve, reject) => {
      const idx = db.transaction("ai_cache", "readonly").objectStore("ai_cache").index("by_project");
      const r = idx.getAllKeys(projectId);
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    if (!keys.length) return;
    await new Promise<void>((resolve, reject) => {
      const t = db.transaction("ai_cache", "readwrite");
      const store = t.objectStore("ai_cache");
      for (const k of keys) store.delete(k);
      t.oncomplete = () => resolve();
      t.onerror = () => reject(t.error);
    });
  } catch {
    /* ignore cleanup failure */
  }
}

function tx(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    fn(t.objectStore(store));
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

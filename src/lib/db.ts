/* Project library: IndexedDB persistence for edited projects, small video blobs,
   and local AI blueprint/transcript cache (prevents repeat API calls).

   Sprint 1A hygiene:
   - Never persist sample clips (zerocut-sample.*)
   - Deduplicate projects by (fileName + fileSize)
   - Auto-prune to keep at most the 3 most recent edited projects */

import type { AIBlueprint, AIWordTimestamp, ProjectMeta, TranscriptSegment } from "./types";

const DB_NAME = "zerocut";
const DB_VER = 2;
const MAX_VIDEO_BLOB = 220 * 1024 * 1024; // keep videos under ~220MB locally
export const MAX_RECENT_PROJECTS = 3;
export const AI_CACHE_VERSION = "v4.3.4";

export function isSampleFileName(fileName: string): boolean {
  return /^zerocut-sample\./i.test(fileName.trim());
}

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

/** Save project with (fileName + fileSize) deduplication and auto-prune to 3 most recent. */
export async function saveProject(p: ProjectMeta): Promise<void> {
  if (isSampleFileName(p.fileName) || isSampleFileName(p.name)) return;
  const db = await open();

  // Deduplicate existing entries matching the same fileName + fileSize
  const existingAll = await getAllRawProjects(db);
  for (const old of existingAll) {
    if (
      old.id !== p.id &&
      p.fileName &&
      p.fileSize > 0 &&
      old.fileName === p.fileName &&
      old.fileSize === p.fileSize
    ) {
      await tx(db, "projects", "readwrite", (s) => s.delete(old.id));
      await tx(db, "blobs", "readwrite", (s) => s.delete(old.id));
      await deleteAICacheByProject(old.id);
    }
  }

  await tx(db, "projects", "readwrite", (s) => s.put(p));

  // Auto-prune to keep at most MAX_RECENT_PROJECTS (excluding any sample leftovers)
  const after = (await getAllRawProjects(db)).sort((a, b) => b.updatedAt - a.updatedAt);
  const toDelete = after.filter((x) => isSampleFileName(x.fileName) || isSampleFileName(x.name));
  const real = after.filter((x) => !isSampleFileName(x.fileName) && !isSampleFileName(x.name));
  if (real.length > MAX_RECENT_PROJECTS) {
    toDelete.push(...real.slice(MAX_RECENT_PROJECTS));
  }
  for (const stale of toDelete) {
    await tx(db, "projects", "readwrite", (s) => s.delete(stale.id));
    await tx(db, "blobs", "readwrite", (s) => s.delete(stale.id));
    await deleteAICacheByProject(stale.id);
  }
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

function getAllRawProjects(db: IDBDatabase): Promise<ProjectMeta[]> {
  return new Promise((resolve, reject) => {
    const s = db.transaction("projects", "readonly").objectStore("projects");
    const r = s.getAll();
    r.onsuccess = () => resolve((r.result as ProjectMeta[]) ?? []);
    r.onerror = () => reject(r.error);
  });
}

/** List at most 3 recent real edited projects (sample clips filtered & pruned). */
export async function listProjects(): Promise<ProjectMeta[]> {
  const db = await open();
  const all = await getAllRawProjects(db);
  const real = all
    .filter((p) => !isSampleFileName(p.fileName) && !isSampleFileName(p.name))
    .sort((a, b) => b.updatedAt - a.updatedAt);
  return real.slice(0, MAX_RECENT_PROJECTS);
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
  const full: AICacheEntry = { ...entry, key: `${AI_CACHE_VERSION}::${entry.projectId}::${entry.fingerprint}` };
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
      const r = s.get(`${AI_CACHE_VERSION}::${projectId}::${fingerprint}`);
      r.onsuccess = () => resolve((r.result as AICacheEntry) ?? null);
      r.onerror = () => reject(r.error);
    });
    if (exact) return exact;
  }
  return new Promise<AICacheEntry | null>((resolve, reject) => {
    const idx = db.transaction("ai_cache", "readonly").objectStore("ai_cache").index("by_fingerprint");
    const r = idx.getAll(fingerprint);
    r.onsuccess = () => {
      const rows = ((r.result as AICacheEntry[]) ?? []).filter((row) =>
        String(row.key ?? "").startsWith(`${AI_CACHE_VERSION}::`)
      );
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

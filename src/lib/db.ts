/* Project library: IndexedDB persistence for projects (+ small video blobs). */

import type { ProjectMeta } from "./types";

const DB_NAME = "zerocut";
const DB_VER = 1;
const MAX_VIDEO_BLOB = 220 * 1024 * 1024; // keep videos under ~220MB locally

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") return reject(new Error("no idb"));
    const req = indexedDB.open(DB_NAME, DB_VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("projects")) db.createObjectStore("projects", { keyPath: "id" });
      if (!db.objectStoreNames.contains("blobs")) db.createObjectStore("blobs");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveProject(p: ProjectMeta): Promise<void> {
  const db = await open();
  await tx(db, "projects", "readwrite", (s) => s.put(p));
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

function tx(db: IDBDatabase, store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<void> {
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    fn(t.objectStore(store));
    t.oncomplete = () => resolve();
    t.onerror = () => reject(t.error);
  });
}

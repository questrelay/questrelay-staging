import { loadLibraryEpoch } from "./storage";
import type { Guide, GuideProgress } from "./types";
import { readGuideFile } from "./guideFile";
import { isStoredProgress, readPlannerRaw, STORAGE_PREFIX, unpack, writePlannerValues } from "./storageMigration";

export interface GuideLibrary {
  guides: Guide[];
  active: string | null;
  progress: Record<string, GuideProgress>;
}

const lockName = STORAGE_PREFIX + "library";
let coordinationDb: Promise<IDBDatabase> | undefined;

// Older webviews without Web Locks can serialize synchronous localStorage work
// inside overlapping IndexedDB read/write transactions on the same object store.
function databaseLock<T>(work: () => T): Promise<T> {
  coordinationDb ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(lockName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("lock");
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); coordinationDb = undefined; };
      resolve(db);
    };
    request.onerror = () => { coordinationDb = undefined; reject(request.error); };
  });
  return coordinationDb.then(db => new Promise<T>((resolve, reject) => {
    const tx = db.transaction("lock", "readwrite");
    let result: T;
    tx.objectStore("lock").get(0).onsuccess = () => {
      try { result = work(); }
      catch (error) { reject(error); tx.abort(); }
    };
    tx.oncomplete = () => resolve(result);
    tx.onabort = () => reject(tx.error ?? new Error("Library storage is unavailable."));
  }));
}

export async function withLibraryLock<T>(work: () => T): Promise<T> {
  if (globalThis.navigator?.locks) return navigator.locks.request(lockName, async () => {
    try {
      return work();
    } finally {
      // Let the browser checkpoint its localStorage snapshot before releasing
      // the lock, including when the work had to roll back a partial write.
      await new Promise<void>(resolve => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = () => { port1.close(); port2.close(); resolve(); };
        port2.postMessage(null);
      });
    }
  });
  if (typeof indexedDB !== "undefined") return databaseLock(work);
  throw new Error("This browser cannot safely coordinate guide library changes.");
}

let cachedGuides: { store: Storage; raw: string | null; guides: Guide[] } | undefined;

// Checking the packed string lets progress updates reuse unchanged guides without
// inflating, parsing and repairing thousands of steps on every click.
function currentGuides(store: Storage): Guide[] {
  const raw = readPlannerRaw(store, STORAGE_PREFIX + "guides");
  if (cachedGuides?.store === store && cachedGuides.raw === raw) return cachedGuides.guides;
  const entries: unknown = raw === null ? [] : JSON.parse(unpack(raw));
  if (!Array.isArray(entries)) throw new Error("Invalid guide library.");
  const guides = entries.map(entry => {
    const guide = readGuideFile(entry);
    if (!guide) throw new Error("Invalid stored guide.");
    return guide;
  });
  cachedGuides = { store, raw, guides };
  return guides;
}

export function readLibrary(store: Storage = localStorage): GuideLibrary {
  const guides = currentGuides(store);
  const progress = JSON.parse(readPlannerRaw(store, STORAGE_PREFIX + "progress") ?? "{}");
  const active = JSON.parse(readPlannerRaw(store, STORAGE_PREFIX + "active") ?? "null");
  if (!isStoredProgress(progress) || (active !== null && typeof active !== "string"))
    throw new Error("Invalid saved guide progress or selection.");
  return { guides, active, progress };
}

export function changeLibrary(expectedEpoch: string | null, edit: (current: GuideLibrary) => GuideLibrary | null) {
  return withLibraryLock(() => {
    const current = readLibrary();
    const epoch = loadLibraryEpoch();
    const next = expectedEpoch === epoch ? edit(current) : null;
    if (!next) return { library: current, epoch, accepted: false };
    const changes: Partial<GuideLibrary> = {};
    if (next.guides !== current.guides) changes.guides = next.guides;
    if (next.active !== current.active) changes.active = next.active;
    if (next.progress !== current.progress) changes.progress = next.progress;
    writePlannerValues(localStorage, changes);
    if (changes.guides) cachedGuides = {
      store: localStorage, raw: readPlannerRaw(localStorage, STORAGE_PREFIX + "guides"), guides: next.guides,
    };
    return { library: next, epoch, accepted: true };
  });
}

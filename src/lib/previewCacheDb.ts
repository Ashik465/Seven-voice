import type { VoiceProfile } from "../data/voices";

interface StoredPreviewRecord {
  voiceId: string;
  blob: Blob;
  createdAt: number;
}

const DB_NAME = "voxgemini_voice_previews_db";
const DB_VERSION = 1;
const STORE_NAME = "previews";

// In-memory object URL cache for instant replay without re-reading IDB or calling API
const memoryUrlCache = new Map<string, string>();
const inFlightRequests = new Map<string, Promise<{ url: string; source: "memory" | "indexeddb" | "server" }>>();
const listeners = new Set<() => void>();

function notifyListeners() {
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Ignore listener errors
    }
  });
}

export function subscribePreviewCache(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function openPreviewDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "voiceId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Preview IndexedDB unavailable"));
  });
}

export async function getPreviewBlob(voiceId: string): Promise<Blob | null> {
  try {
    const db = await openPreviewDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(voiceId);
      req.onsuccess = () => {
        const rec = req.result as StoredPreviewRecord | undefined;
        resolve(rec?.blob || null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function hasPreviewBlob(voiceId: string): Promise<boolean> {
  if (memoryUrlCache.has(voiceId)) return true;
  const blob = await getPreviewBlob(voiceId);
  return Boolean(blob);
}

export async function savePreviewBlob(voiceId: string, blob: Blob): Promise<void> {
  try {
    const oldUrl = memoryUrlCache.get(voiceId);
    if (oldUrl) {
      URL.revokeObjectURL(oldUrl);
    }
    memoryUrlCache.set(voiceId, URL.createObjectURL(blob));

    const db = await openPreviewDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      const record: StoredPreviewRecord = {
        voiceId,
        blob,
        createdAt: Date.now(),
      };
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    notifyListeners();
  } catch {
    // Still keep in-memory URL even if IndexedDB quota is constrained
    notifyListeners();
  }
}

export async function deletePreviewBlob(voiceId: string): Promise<void> {
  const oldUrl = memoryUrlCache.get(voiceId);
  if (oldUrl) {
    URL.revokeObjectURL(oldUrl);
    memoryUrlCache.delete(voiceId);
  }
  try {
    const db = await openPreviewDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(voiceId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage cleanup errors
  }
  notifyListeners();
}

export async function listLocalPreviewIds(): Promise<string[]> {
  try {
    const db = await openPreviewDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).getAllKeys();
      req.onsuccess = () => {
        resolve(((req.result as IDBValidKey[]) || []).map((k) => String(k)));
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return Array.from(memoryUrlCache.keys());
  }
}

export async function fetchAllCachedPreviewIds(): Promise<Set<string>> {
  const ids = new Set<string>(memoryUrlCache.keys());
  try {
    const localIds = await listLocalPreviewIds();
    localIds.forEach((id) => ids.add(id));
  } catch {
    // Ignore local read error
  }
  try {
    const res = await fetch("/api/voice-previews");
    if (res.ok) {
      const data = await res.json().catch(() => ({}));
      if (Array.isArray(data.cachedIds)) {
        data.cachedIds.forEach((id: unknown) => {
          if (typeof id === "string" && id) ids.add(id);
        });
      }
    }
  } catch {
    // Ignore network error when listing server cache
  }
  return ids;
}

const PREVIEW_REVISION_KEY = "voxgemini_preview_rev_bangla2d_v4";
let revisionChecked = false;

async function ensurePreviewRevisionFresh(): Promise<void> {
  if (revisionChecked) return;
  revisionChecked = true;
  try {
    if (window.localStorage.getItem(PREVIEW_REVISION_KEY) !== "1") {
      await deletePreviewBlob("bangla_2d_golpo");
      window.localStorage.setItem(PREVIEW_REVISION_KEY, "1");
    }
  } catch {
    // Ignore storage errors
  }
}

export async function getOrFetchVoicePreview(
  voice: VoiceProfile
): Promise<{ url: string; source: "memory" | "indexeddb" | "server" }> {
  await ensurePreviewRevisionFresh();

  // 1. Instant in-memory hit
  const memUrl = memoryUrlCache.get(voice.id);
  if (memUrl) {
    return { url: memUrl, source: "memory" };
  }

  // Deduplicate concurrent clicks on the same voice
  const pending = inFlightRequests.get(voice.id);
  if (pending) {
    return pending;
  }

  const task = (async (): Promise<{ url: string; source: "memory" | "indexeddb" | "server" }> => {
    // 2. Permanent browser IndexedDB hit (survives reloads & restarts with 0 API calls)
    const idbBlob = await getPreviewBlob(voice.id);
    if (idbBlob) {
      const url = URL.createObjectURL(idbBlob);
      memoryUrlCache.set(voice.id, url);
      return { url, source: "indexeddb" };
    }

    // 3. Server disk cache or one-time Gemini synthesis -> permanently saved on server disk + IndexedDB
    const response = await fetch("/api/voice-preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        voiceId: voice.id,
        text: voice.sampleLine,
        voiceName: voice.baseVoiceId,
        languageLock: voice.defaultLanguageLock,
        voicePersonaStyle: voice.lockedStylePrompt,
        speed: voice.defaultSpeed,
      }),
    });

    if (!response.ok) {
      const errData = await response.json().catch(() => ({}));
      throw new Error(
        errData.message || `Could not play voice preview (HTTP ${response.status}).`
      );
    }

    const audioBlob = await response.blob();
    if (!audioBlob || audioBlob.size === 0) {
      throw new Error("Received empty audio preview.");
    }

    await savePreviewBlob(voice.id, audioBlob);
    const savedUrl = memoryUrlCache.get(voice.id) || URL.createObjectURL(audioBlob);
    memoryUrlCache.set(voice.id, savedUrl);
    return { url: savedUrl, source: "server" };
  })();

  inFlightRequests.set(voice.id, task);
  try {
    return await task;
  } finally {
    inFlightRequests.delete(voice.id);
  }
}

import type { EmotionOption, LanguageLock, TtsModelId, VoiceId } from "../data/voices";

export interface VoiceoverRecord {
  id: string;
  title: string;
  script: string;
  voiceId: VoiceId | string;
  voiceProfileId?: string;
  baseVoiceId?: VoiceId;
  ttsModel?: TtsModelId;
  stylePrompt: string;
  voicePersonaStyle?: string;
  languageLock?: LanguageLock;
  emotion?: EmotionOption;
  speed?: number;
  pauseMs?: number;
  expressionOverrideEnabled?: boolean;
  shortsBeatMode?: boolean;
  broadcastMasteringEnabled?: boolean;
  durationSec: number;
  charCount: number;
  chunkCount: number;
  source: "tts" | "revoice" | "clone";
  createdAt: number;
  wavBlob: Blob;
}

const DB_NAME = "voxgemini_studio_db";
const DB_VERSION = 1;
const STORE_NAME = "voiceovers";
export const MAX_HISTORY_ITEMS = 150;

let persistRequested = false;
function requestPersistentStorage(): void {
  if (persistRequested) return;
  persistRequested = true;
  try {
    if (typeof navigator !== "undefined" && navigator.storage?.persist) {
      void navigator.storage.persist().catch(() => {});
    }
  } catch {
    // Ignore unsupported environments
  }
}

function openDb(): Promise<IDBDatabase> {
  requestPersistentStorage();
  return new Promise((resolve, reject) => {
    const req = window.indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("IndexedDB unavailable"));
  });
}

export async function listVoiceovers(): Promise<VoiceoverRecord[]> {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readonly");
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = (req.result as VoiceoverRecord[]) || [];
        items.sort((a, b) => b.createdAt - a.createdAt);
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

async function putRecord(db: IDBDatabase, record: VoiceoverRecord): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveVoiceover(record: VoiceoverRecord): Promise<void> {
  try {
    const db = await openDb();
    try {
      await putRecord(db, record);
    } catch {
      // If browser storage quota is full, free space by removing the oldest 3 items and retry once
      const existing = await listVoiceovers();
      if (existing.length > 0) {
        const oldest = existing.slice(-3);
        await new Promise<void>((resolve) => {
          const pruneTx = db.transaction(STORE_NAME, "readwrite");
          const store = pruneTx.objectStore(STORE_NAME);
          for (const item of oldest) store.delete(item.id);
          pruneTx.oncomplete = () => resolve();
          pruneTx.onerror = () => resolve();
        });
        await putRecord(db, record);
      }
    }

    // Keep storage bounded to MAX_HISTORY_ITEMS newest recordings
    const all = await listVoiceovers();
    if (all.length > MAX_HISTORY_ITEMS) {
      const toDelete = all.slice(MAX_HISTORY_ITEMS);
      const pruneTx = db.transaction(STORE_NAME, "readwrite");
      const pruneStore = pruneTx.objectStore(STORE_NAME);
      for (const old of toDelete) {
        pruneStore.delete(old.id);
      }
    }
  } catch {
    // Gracefully fall back to in-memory session state if storage quota is restricted
  }
}

export async function deleteVoiceover(id: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage errors
  }
}

export async function clearVoiceovers(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, "readwrite");
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore storage errors
  }
}

import type { EditorProject } from '../types/editor';
import { BUILT_IN_AUDIO_PRESETS, getOrCreateBuiltInAudio } from './mediaUtils';

const DB_NAME = 'cutstudio-db';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const STORE_BLOBS = 'media-blobs';
const CURRENT_PROJECT_KEY = 'active-project';

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PROJECTS)) {
        db.createObjectStore(STORE_PROJECTS);
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Saves an imported media File/Blob to OPFS (Origin Private File System) when available
 * so large video files (up to ~2GB) do not bloat IndexedDB RAM/storage overhead.
 * Falls back transparently to IndexedDB Blob storage if OPFS is unavailable.
 */
export async function saveMediaBlob(storageKey: string, blob: Blob): Promise<void> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && 'getDirectory' in navigator.storage) {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('cutstudio-media', { create: true });
      const fileHandle = await dir.getFileHandle(storageKey, { create: true });
      const writable = await fileHandle.createWritable();
      await writable.write(blob);
      await writable.close();
      return;
    }
  } catch {
    // Fall through to IndexedDB
  }

  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readwrite');
      tx.objectStore(STORE_BLOBS).put(blob, storageKey);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Could not persist media blob:', err);
  }
}

export async function loadMediaBlob(storageKey: string): Promise<Blob | null> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage && 'getDirectory' in navigator.storage) {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle('cutstudio-media', { create: false });
      const fileHandle = await dir.getFileHandle(storageKey, { create: false });
      return await fileHandle.getFile();
    }
  } catch {
    // Not in OPFS or OPFS unavailable
  }

  try {
    const db = await openDB();
    return await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).get(storageKey);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveProjectToDB(project: EditorProject): Promise<void> {
  try {
    const db = await openDB();
    // Strip volatile blob: URLs for persisted user assets; they'll be restored via storageKey
    const serializable: EditorProject = {
      ...project,
      media: project.media.map((m) => ({
        ...m,
        src: m.storageKey ? '' : m.src,
      })),
      tracks: project.tracks.map((t) => ({
        ...t,
        clips: t.clips.map((c) => {
          const media = c.mediaId ? project.media.find((m) => m.id === c.mediaId) : undefined;
          return {
            ...c,
            src: media?.storageKey ? '' : c.src,
          };
        }),
      })),
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).put(serializable, CURRENT_PROJECT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    console.warn('Autosave failed:', err);
  }
}

export async function loadProjectFromDB(): Promise<EditorProject | null> {
  try {
    const db = await openDB();
    const project = await new Promise<EditorProject | null>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).get(CURRENT_PROJECT_KEY);
      req.onsuccess = () => resolve((req.result as EditorProject) || null);
      req.onerror = () => reject(req.error);
    });
    if (!project) return null;

    // Restore object URLs from OPFS/IDB for persisted media blobs, and refresh built-in synthesized audio
    const urlMap = new Map<string, string>();
    const restoredMedia = await Promise.all(
      project.media.map(async (m) => {
        if (m.isBuiltIn && m.kind === 'audio') {
          const preset = BUILT_IN_AUDIO_PRESETS.find((p) => p.id === m.id);
          if (preset) {
            const built = getOrCreateBuiltInAudio(preset);
            urlMap.set(m.id, built.url);
            return { ...m, src: built.url, waveform: built.waveform };
          }
        }
        if (m.storageKey) {
          const blob = await loadMediaBlob(m.storageKey);
          if (blob) {
            const url = URL.createObjectURL(blob);
            urlMap.set(m.id, url);
            return { ...m, src: url };
          }
        }
        return m;
      })
    );

    const restoredTracks = project.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => {
        if (c.mediaId && urlMap.has(c.mediaId)) {
          return { ...c, src: urlMap.get(c.mediaId)! };
        }
        return c;
      }),
    }));

    return {
      ...project,
      media: restoredMedia,
      tracks: restoredTracks,
    };
  } catch (err) {
    console.warn('Failed to load autosaved project:', err);
    return null;
  }
}

export async function clearSavedProject(): Promise<void> {
  try {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(CURRENT_PROJECT_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore
  }
}

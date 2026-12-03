// IndexedDB store for local PDF uploads, custom 4K wallpapers, and AI shard images

const DB_NAME = 'sat_2077_vault_db';
const STORE_NAME = 'pdfs';
const WALLPAPER_STORE = 'wallpapers';
const SHARD_IMAGE_STORE = 'shard_images';
const ACTIVE_WALLPAPER_KEY = 'active-wallpaper';
const DB_VERSION = 3;

interface StoredPdf {
  id: string;
  name: string;
  size: number;
  blob: Blob;
  uploadedAt: string;
}

interface StoredWallpaper {
  id: string;
  blob: Blob;
  updatedAt: string;
}

export interface StoredShardImage {
  id: string;
  blob: Blob;
  mimeType: string;
  createdAt: number;
}

function openDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('IndexedDB is unavailable in this environment'));
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(WALLPAPER_STORE)) {
        db.createObjectStore(WALLPAPER_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(SHARD_IMAGE_STORE)) {
        db.createObjectStore(SHARD_IMAGE_STORE, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
    req.onblocked = () => reject(new Error('IndexedDB open blocked'));
  });
}

export async function saveLocalPdf(id: string, file: File): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const record: StoredPdf = {
      id,
      name: file.name,
      size: file.size,
      blob: file,
      uploadedAt: new Date().toISOString(),
    };
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save PDF'));
    tx.onabort = () => reject(tx.error ?? new Error('PDF transaction aborted'));
  });
}

export async function getLocalPdfBlob(id: string): Promise<Blob | null> {
  if (!id || typeof indexedDB === 'undefined') return null;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(id);
    req.onsuccess = () => {
      const rec = req.result as StoredPdf | undefined;
      resolve(rec ? rec.blob : null);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function deleteLocalPdf(id: string): Promise<void> {
  if (!id || typeof indexedDB === 'undefined') return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to delete PDF'));
    tx.onabort = () => reject(tx.error ?? new Error('PDF delete transaction aborted'));
  });
}

export async function saveCustomWallpaper(file: Blob): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(WALLPAPER_STORE, 'readwrite');
    const store = tx.objectStore(WALLPAPER_STORE);
    const record: StoredWallpaper = {
      id: ACTIVE_WALLPAPER_KEY,
      blob: file,
      updatedAt: new Date().toISOString(),
    };
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to save wallpaper'));
    tx.onabort = () => reject(tx.error ?? new Error('Wallpaper transaction aborted'));
  });
}

export async function getCustomWallpaper(): Promise<Blob | null> {
  if (typeof indexedDB === 'undefined') return null;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(WALLPAPER_STORE, 'readonly');
    const store = tx.objectStore(WALLPAPER_STORE);
    const req = store.get(ACTIVE_WALLPAPER_KEY);
    req.onsuccess = () => {
      const rec = req.result as StoredWallpaper | undefined;
      resolve(rec ? rec.blob : null);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function clearCustomWallpaper(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(WALLPAPER_STORE, 'readwrite');
    tx.objectStore(WALLPAPER_STORE).delete(ACTIVE_WALLPAPER_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to clear wallpaper'));
    tx.onabort = () => reject(tx.error ?? new Error('Wallpaper clear transaction aborted'));
  });
}

export async function putShardImage(id: string, blob: Blob, mimeType?: string): Promise<void> {
  const cleanId = id.trim();
  if (!cleanId) {
    throw new Error('Shard image id must be non-empty');
  }
  if (!blob) {
    throw new Error('Shard image blob is required');
  }
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(SHARD_IMAGE_STORE, 'readwrite');
    const store = tx.objectStore(SHARD_IMAGE_STORE);
    const record: StoredShardImage = {
      id: cleanId,
      blob,
      mimeType: mimeType || blob.type || 'image/webp',
      createdAt: Date.now(),
    };
    store.put(record);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to store shard image'));
    tx.onabort = () => reject(tx.error ?? new Error('Shard image transaction aborted'));
  });
}

export async function getShardImage(id: string): Promise<Blob | null> {
  const cleanId = id.trim();
  if (!cleanId || typeof indexedDB === 'undefined') return null;
  try {
    const db = await openDb();
    if (!db.objectStoreNames.contains(SHARD_IMAGE_STORE)) return null;
    return await new Promise<Blob | null>((resolve) => {
      try {
        const tx = db.transaction(SHARD_IMAGE_STORE, 'readonly');
        const store = tx.objectStore(SHARD_IMAGE_STORE);
        const req = store.get(cleanId);
        req.onsuccess = () => {
          const rec = req.result as StoredShardImage | undefined;
          resolve(rec?.blob ?? null);
        };
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  } catch {
    return null;
  }
}

export async function deleteShardImage(id: string): Promise<void> {
  const cleanId = id.trim();
  if (!cleanId || typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb();
    if (!db.objectStoreNames.contains(SHARD_IMAGE_STORE)) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SHARD_IMAGE_STORE, 'readwrite');
      tx.objectStore(SHARD_IMAGE_STORE).delete(cleanId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to delete shard image'));
      tx.onabort = () => reject(tx.error ?? new Error('Shard image delete aborted'));
    });
  } catch {
    // Ignore NotFoundError / unavailable IDB cleanly
  }
}

export async function clearShardImages(): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDb();
    if (!db.objectStoreNames.contains(SHARD_IMAGE_STORE)) return;
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(SHARD_IMAGE_STORE, 'readwrite');
      tx.objectStore(SHARD_IMAGE_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Failed to clear shard images'));
      tx.onabort = () => reject(tx.error ?? new Error('Shard images clear aborted'));
    });
  } catch {
    // Ignore unavailable IDB cleanly
  }
}

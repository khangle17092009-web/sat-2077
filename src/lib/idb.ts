// IndexedDB store for local PDF uploads and custom 4K wallpapers

const DB_NAME = 'sat_2077_vault_db';
const STORE_NAME = 'pdfs';
const WALLPAPER_STORE = 'wallpapers';
const ACTIVE_WALLPAPER_KEY = 'active-wallpaper';
const DB_VERSION = 2;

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

function openDb(): Promise<IDBDatabase> {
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
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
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
    tx.onerror = () => reject(tx.error);
  });
}

export async function getLocalPdfBlob(id: string): Promise<Blob | null> {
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
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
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
    tx.onerror = () => reject(tx.error);
  });
}

export async function getCustomWallpaper(): Promise<Blob | null> {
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
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(WALLPAPER_STORE, 'readwrite');
    tx.objectStore(WALLPAPER_STORE).delete(ACTIVE_WALLPAPER_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

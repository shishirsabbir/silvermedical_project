import type { ImageProject } from '@silver-medical/contracts/media-project';

export interface ImageDraft {
  project: ImageProject;
  extraSources: Map<string, Blob>;
}

let database: Promise<IDBDatabase> | undefined;

function openDrafts() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('silvermedical-image-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('images');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(request.error); };
  });
  return database;
}

export async function readDraft(key: string) {
  const db = await openDrafts();
  return new Promise<ImageDraft | undefined>((resolve, reject) => {
    const tx = db.transaction('images', 'readonly');
    const request = tx.objectStore('images').get(key);
    request.onsuccess = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

export async function writeDraft(key: string, value?: ImageDraft) {
  const db = await openDrafts();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('images', 'readwrite');
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error);
    const store = tx.objectStore('images');
    if (value) store.put(value, key);
    else store.delete(key);
  });
}

// IndexedDB の薄いラッパー。
// 設定・ルート情報は kv ストア、写真は photos ストア（データURL文字列）に保存する。
const DB_NAME = 'shuttle-route-db';
const DB_VERSION = 1;
const KV = 'kv';
const PHOTOS = 'photos';

let dbPromise = null;

function openDb() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(KV)) db.createObjectStore(KV);
      if (!db.objectStoreNames.contains(PHOTOS)) db.createObjectStore(PHOTOS);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function run(storeName, mode, fn) {
  return openDb().then(db => new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const req = fn(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(req ? req.result : undefined);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  }));
}

export const kvGet = key => run(KV, 'readonly', s => s.get(key));
export const kvSet = (key, value) => run(KV, 'readwrite', s => s.put(value, key));

export const photoGet = id => run(PHOTOS, 'readonly', s => s.get(id));
export const photoPut = (id, dataUrl) => run(PHOTOS, 'readwrite', s => s.put(dataUrl, id));
export const photoDel = id => run(PHOTOS, 'readwrite', s => s.delete(id));
export const photoKeys = () => run(PHOTOS, 'readonly', s => s.getAllKeys());

/** 複数の写真をまとめて取得して {id: dataUrl} を返す。 */
export async function photoMap(ids) {
  const unique = [...new Set(ids.filter(Boolean))];
  const entries = await Promise.all(unique.map(async id => [id, await photoGet(id)]));
  return Object.fromEntries(entries.filter(([, v]) => v));
}

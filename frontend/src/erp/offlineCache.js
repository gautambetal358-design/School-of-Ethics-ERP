const DB_NAME = "soe-erp-offline-cache";
const STORE_NAME = "api-read-cache";
const DB_VERSION = 1;
let dbPromise;

function openDb() {
  if (!("indexedDB" in window)) return Promise.reject(new Error("IndexedDB unavailable"));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE_NAME)) {
          request.result.createObjectStore(STORE_NAME, { keyPath: "key" });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open offline cache"));
    });
  }
  return dbPromise;
}

function readRequest(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Offline cache request failed"));
  });
}

function commit(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error("Offline cache write failed"));
    tx.onabort = () => reject(tx.error || new Error("Offline cache write interrupted"));
  });
}

export async function readApiCache(key) {
  const db = await openDb();
  const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(key);
  return readRequest(request);
}

export async function writeApiCache(key, data) {
  const db = await openDb();
  const tx = db.transaction(STORE_NAME, "readwrite");
  const done = commit(tx);
  tx.objectStore(STORE_NAME).put({ key, data, savedAt: new Date().toISOString() });
  await done;
}

export const apiCacheKey = (userId, path, year) => `${userId}|${year || "current"}|${path}`;

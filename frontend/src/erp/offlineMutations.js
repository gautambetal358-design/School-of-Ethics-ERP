import { apiCacheKey, readApiCache } from "@/erp/offlineCache";

const DB_NAME = "soe-erp-offline-mutations";
const STORE = "operations";
const VERSION = 1;
let dbPromise;

function openDb() {
  if (!("indexedDB" in window)) return Promise.reject(new Error("Offline storage is unavailable in this browser."));
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, VERSION);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) request.result.createObjectStore(STORE, { keyPath: "operationId" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open offline queue."));
    });
  }
  return dbPromise;
}

function requestValue(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Offline queue request failed."));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error || new Error("Offline queue write failed."));
    tx.onabort = () => reject(tx.error || new Error("Offline queue write interrupted."));
  });
}

async function save(item) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const done = txDone(tx);
  tx.objectStore(STORE).put(item);
  await done;
}

export async function enqueueMutation({ userId, method, path, data, params, operationId, dedupe = false }) {
  if (!userId) throw new Error("Sign in again before saving changes offline.");
  const dataType = typeof FormData !== "undefined" && data instanceof FormData ? "formData" : "json";
  const payload = dataType === "formData" ? Array.from(data.entries()) : data;
  let baseline = null;
  if (["put", "patch"].includes(String(method).toLowerCase())) {
    try {
      const cached = await readApiCache(apiCacheKey(userId, path, window.sessionStorage.getItem("erp_year") || ""));
      baseline = cached?.data ?? null;
    } catch {
      // The operation can still be queued without a conflict baseline.
    }
  }
  const methodName = String(method).toLowerCase();
  const fingerprintPayload = dataType === "formData"
    ? payload.map(([key, value]) => [key, value instanceof Blob ? { name: value.name, size: value.size, type: value.type, lastModified: value.lastModified } : value])
    : payload;
  const fingerprint = JSON.stringify({ method: methodName, path, params: params || null, payload: fingerprintPayload });
  if (dedupe) {
    const db = await openDb();
    const queued = await requestValue(db.transaction(STORE, "readonly").objectStore(STORE).getAll());
    const recent = queued.find((item) => item.userId === userId && item.status === "pending" && item.fingerprint === fingerprint &&
      Date.now() - new Date(item.createdAt).getTime() < 5000);
    if (recent) return recent;
  }
  const item = {
    operationId,
    userId,
    method: methodName,
    path,
    dataType,
    payload,
    params: params || null,
    baseline,
    fingerprint,
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  await save(item);
  return item;
}

export async function listMutationQueue(userId) {
  if (!userId) return [];
  const db = await openDb();
  const items = await requestValue(db.transaction(STORE, "readonly").objectStore(STORE).getAll());
  return items.filter((item) => item.userId === userId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

async function remove(operationId) {
  const db = await openDb();
  const tx = db.transaction(STORE, "readwrite");
  const done = txDone(tx);
  tx.objectStore(STORE).delete(operationId);
  await done;
}

function restoreData(item) {
  if (item.dataType !== "formData") return item.payload;
  const form = new FormData();
  item.payload.forEach(([key, value]) => form.append(key, value));
  return form;
}

function sameValue(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

function changedFields(item, current) {
  if (!item.baseline || !current || !item.payload || typeof item.payload !== "object" || Array.isArray(item.payload)) return [];
  return Object.keys(item.payload).filter((key) =>
    !sameValue(item.baseline[key], current[key]) &&
    !sameValue(item.payload[key], current[key])
  );
}

export async function syncMutationQueue(api, userId) {
  if (!userId || !navigator.onLine) return { synced: 0, pending: 0 };
  const items = await listMutationQueue(userId);
  let synced = 0;

  for (const item of items) {
    if (item.status !== "pending") continue;
    try {
      if (item.baseline && ["put", "patch"].includes(item.method)) {
        let current;
        try {
          current = await api("get", item.path, undefined, {
            params: item.params || undefined,
            skipOfflineQueue: true,
            requireNetwork: true,
          });
        } catch (error) {
          const status = error?.response?.status;
          if (status === 404 || status === 405) current = null;
          else if (!navigator.onLine || !error?.response || status >= 500 || status === 425) break;
          else {
            await save({ ...item, status: "error", lastError: error?.response?.data?.detail || error.message });
            continue;
          }
        }
        const fields = changedFields(item, current);
        if (fields.length) {
          await save({ ...item, status: "conflict", conflictFields: fields, serverSnapshot: current });
          continue;
        }
      }

      await api(item.method, item.path, restoreData(item), {
        params: item.params || undefined,
        operationId: item.operationId,
        skipOfflineQueue: true,
      });
      await remove(item.operationId);
      synced += 1;
      window.dispatchEvent(new Event("erp-offline-synced"));
    } catch (error) {
      if (!navigator.onLine || !error?.response || error?.response?.status === 425) break;
      await save({ ...item, status: "error", lastError: error?.response?.data?.detail || error.message });
    }
  }
  return { synced, pending: (await listMutationQueue(userId)).length };
}

export async function forceSyncMutation(api, item) {
  await api(item.method, item.path, restoreData(item), {
    params: item.params || undefined,
    operationId: item.operationId,
    skipOfflineQueue: true,
  });
  await remove(item.operationId);
  window.dispatchEvent(new Event("erp-offline-synced"));
}

export async function discardMutation(operationId) {
  await remove(operationId);
  window.dispatchEvent(new Event("erp-offline-synced"));
}

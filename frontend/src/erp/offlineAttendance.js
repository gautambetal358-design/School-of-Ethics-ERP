const DB_NAME = "school-of-ethics-erp-offline";
const DB_VERSION = 1;
const CACHE_STORE = "attendance-cache";
const QUEUE_STORE = "attendance-queue";

let databasePromise;

function openDatabase() {
  if (!("indexedDB" in window)) return Promise.reject(new Error("Offline storage is unavailable in this browser."));
  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(CACHE_STORE)) db.createObjectStore(CACHE_STORE, { keyPath: "key" });
        if (!db.objectStoreNames.contains(QUEUE_STORE)) db.createObjectStore(QUEUE_STORE, { keyPath: "key" });
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error || new Error("Could not open offline storage."));
    });
  }
  return databasePromise;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Offline storage request failed."));
  });
}

async function allFrom(storeName) {
  const db = await openDatabase();
  const tx = db.transaction(storeName, "readonly");
  return requestResult(tx.objectStore(storeName).getAll());
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error("Offline storage transaction failed."));
    tx.onabort = () => reject(tx.error || new Error("Offline storage transaction was interrupted."));
  });
}

async function putIn(storeName, value) {
  const db = await openDatabase();
  const tx = db.transaction(storeName, "readwrite");
  const done = transactionDone(tx);
  tx.objectStore(storeName).put(value);
  await done;
}

async function deleteFrom(storeName, key) {
  const db = await openDatabase();
  const tx = db.transaction(storeName, "readwrite");
  const done = transactionDone(tx);
  tx.objectStore(storeName).delete(key);
  await done;
}

export async function readAttendanceCache(key) {
  const db = await openDatabase();
  return requestResult(db.transaction(CACHE_STORE, "readonly").objectStore(CACHE_STORE).get(key));
}

export async function writeAttendanceCache(key, data) {
  return putIn(CACHE_STORE, { key, data, savedAt: new Date().toISOString() });
}

export async function listAttendanceQueue(userId) {
  if (!userId) return [];
  return (await allFrom(QUEUE_STORE)).filter((item) => item.userId === userId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function queueAttendance(item) {
  const db = await openDatabase();
  const store = db.transaction(QUEUE_STORE, "readwrite").objectStore(QUEUE_STORE);
  const existing = await requestResult(store.get(item.key));
  return putIn(QUEUE_STORE, {
    ...item,
    baseRecords: existing?.baseRecords || item.baseRecords,
    createdAt: existing?.createdAt || item.createdAt || new Date().toISOString(),
    conflicts: existing?.conflicts || [],
  });
}

export async function removeQueuedAttendance(key) {
  return deleteFrom(QUEUE_STORE, key);
}

function pathFor(payload) {
  return `/attendance?${new URLSearchParams({
    date: payload.date,
    class_name: payload.class_name,
    section: payload.section,
  })}`;
}

export async function syncAttendanceQueue(api, userId) {
  if (!userId || !navigator.onLine) return { synced: 0, conflicts: 0 };
  const queue = await listAttendanceQueue(userId);
  let synced = 0;
  let conflicts = 0;

  for (const item of queue) {
    if (item.conflicts?.length) {
      conflicts += 1;
      continue;
    }
    try {
      const current = await api("get", pathFor(item.payload), undefined, { params: { year: item.year }, skipOfflineQueue: true });
      const currentStatus = Object.fromEntries(current.students.map((student) => [student.id, student.status || ""]));
      const changedElsewhere = item.payload.records.filter((record) =>
        (currentStatus[record.student_id] || "") !== (item.baseRecords[record.student_id] || "") &&
        (currentStatus[record.student_id] || "") !== record.status
      );

      if (changedElsewhere.length) {
        await putIn(QUEUE_STORE, {
          ...item,
          conflicts: changedElsewhere.map((record) => ({
            student_id: record.student_id,
            offline_status: record.status,
            server_status: currentStatus[record.student_id] || "",
          })),
        });
        conflicts += 1;
        continue;
      }

      const result = await api("put", "/attendance", item.payload, { params: { year: item.year } });
      if (result.saved !== item.payload.records.length) {
        await putIn(QUEUE_STORE, { ...item, lastError: "Some students are no longer in this active class roster. Review the roster before syncing." });
        continue;
      }
      await deleteFrom(QUEUE_STORE, item.key);
      synced += 1;
    } catch (error) {
      if (!navigator.onLine || !error?.response) break;
      // Keep the item for a later retry; validation and permission errors must remain visible to the user.
      await putIn(QUEUE_STORE, { ...item, lastError: error?.response?.data?.detail || error.message });
    }
  }
  return { synced, conflicts };
}

export async function forceSyncQueuedAttendance(api, item) {
  const result = await api("put", "/attendance", item.payload, { params: { year: item.year } });
  if (result.saved !== item.payload.records.length) {
    throw new Error("Some students are no longer in this active class roster. The offline record was kept for review.");
  }
  await deleteFrom(QUEUE_STORE, item.key);
}

export async function discardQueuedAttendance(key) {
  return deleteFrom(QUEUE_STORE, key);
}

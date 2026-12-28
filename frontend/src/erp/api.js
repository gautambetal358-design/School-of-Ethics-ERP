import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/react";
import { useOfflineSession } from "@/components/auth/offlineAccess";
import { apiCacheKey, readApiCache, writeApiCache } from "@/erp/offlineCache";
import { enqueueMutation } from "@/erp/offlineMutations";
import axios from "axios";

const API = `${process.env.REACT_APP_BACKEND_URL}/api/erp`;

// "" means the current academic year from Settings.
export const selectedYear = () => window.sessionStorage.getItem("erp_year") || "";
export const chooseYear = (year, current) => { year && year !== current ? window.sessionStorage.setItem("erp_year", year) : window.sessionStorage.removeItem("erp_year"); window.location.reload(); };

// Every ERP call carries the signed-in user's session token; the server decides what is allowed.
export function useApi() {
  const { getToken, userId: clerkUserId } = useAuth();
  const offlineSession = useOfflineSession();
  const userId = offlineSession?.userId || clerkUserId;
  return useCallback(async (method, path, data, config = {}) => {
    const { skipOfflineQueue = false, operationId: requestedOperationId = "", requireNetwork = false, ...requestConfig } = config;
    const methodName = String(method).toLowerCase();
    const isRead = methodName === "get";
    const isMutation = ["post", "put", "patch", "delete"].includes(methodName);
    const isAttendanceWrite = methodName === "put" && path.split("?")[0] === "/attendance";
    const shouldQueueMutation = isMutation && !isAttendanceWrite;
    const operationId = isMutation ? requestedOperationId || (window.crypto?.randomUUID ? window.crypto.randomUUID() : `erp-${Date.now()}-${Math.random().toString(36).slice(2)}`) : "";
    const year = selectedYear();  // the Academic Year picked in the top bar applies to every screen
    const params = year && !/[?&]year=/.test(path) ? { year, ...requestConfig.params } : requestConfig.params;
    const key = isRead && userId ? apiCacheKey(userId, path, selectedYear()) : "";
    const queueIfOffline = async (dedupe = false) => {
      await enqueueMutation({ userId, method: methodName, path, data, params, operationId, dedupe });
      const queued = new Error("Saved on this device; it will sync when internet returns.");
      queued.offlineQueued = true;
      throw queued;
    };

    if (offlineSession?.active) {
      if (isRead) {
        if (!key) throw new Error("No saved offline copy is available for this request.");
        const cached = await readApiCache(key);
        if (cached?.data !== undefined) return cached.data;
        throw new Error("This page has not been saved on this PC for offline use yet.");
      }
      if (shouldQueueMutation && !skipOfflineQueue) return queueIfOffline(true);
      if (isAttendanceWrite) throw new Error("Attendance must be saved from the Attendance screen while offline.");
      throw new Error("This action is not available offline.");
    }

    if (shouldQueueMutation && !skipOfflineQueue && !navigator.onLine) await queueIfOffline(true);

    try {
      const token = await getToken();
      const headers = {
        ...(requestConfig.headers || {}),
        Authorization: `Bearer ${token}`,
        ...(operationId ? { "X-ERP-Operation-ID": operationId } : {}),
      };
      const res = await axios({ method: methodName, url: `${API}${path}`, data, ...requestConfig, params, headers });
      if (key) {
        try { await writeApiCache(key, res.data); } catch { /* Continue online if local storage is disabled. */ }
      }
      return res.data;
    } catch (err) {
      if (shouldQueueMutation && !skipOfflineQueue && (!err?.response || err.response.status >= 500)) {
        return queueIfOffline();
      }
      const canUseSavedCopy = key && !requireNetwork && (!navigator.onLine || !err?.response || err.response.status >= 500);
      if (canUseSavedCopy) {
        try {
          const cached = await readApiCache(key);
          if (cached?.data !== undefined) return cached.data;
        } catch { /* Re-throw the original network error below. */ }
      }
      throw err;
    }
  }, [getToken, userId, offlineSession]);
}

export const errorText = (err) => {
  if (err?.offlineQueued) return "Saved on this device. It will sync automatically when internet returns.";
  if (err?.message === "This page has not been saved on this PC for offline use yet.") {
    return "This page has not been saved on this PC yet. Connect to the internet, open this page until its data loads, then try offline again.";
  }
  if (err?.message === "No saved offline copy is available for this request.") {
    return "Offline data is unavailable for this request. Reconnect and open this page once to save its data on this PC.";
  }
  const detail = err?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d) => `${d.loc?.slice(-1)[0]}: ${d.msg}`).join(", ");
  return "Something went wrong. Please try again.";
};

// Loads GET data and reloads when `path` changes or reload() is called.
export function useLoad(path) {
  const api = useApi();
  const { userId: clerkUserId } = useAuth();
  const offlineSession = useOfflineSession();
  const userId = offlineSession?.userId || clerkUserId;
  const [state, setState] = useState({ data: null, error: "" });
  const reload = useCallback(async () => {
    if (!path) return;
    const key = userId ? apiCacheKey(userId, path, selectedYear()) : "";
    try {
      const data = await api("get", path);
      setState({ data, error: "" });
      if (key) {
        try { await writeApiCache(key, data); } catch { /* Keep online use working if local storage is unavailable. */ }
      }
    } catch (err) {
      const canUseSavedCopy = !navigator.onLine || !err?.response || err.response.status >= 500;
      if (key && canUseSavedCopy) {
        try {
          const cached = await readApiCache(key);
          if (cached?.data !== undefined) {
            setState({ data: cached.data, error: "" });
            return;
          }
        } catch { /* Fall through to the normal API error. */ }
      }
      setState({ data: null, error: errorText(err) });
    }
  }, [api, path, userId]);
  useEffect(() => {
    void reload();
    const onOfflineSync = () => { void reload(); };
    window.addEventListener("erp-offline-synced", onOfflineSync);
    return () => window.removeEventListener("erp-offline-synced", onOfflineSync);
  }, [reload]);
  return { ...state, reload };
}

// Private files (photos, documents) are fetched with the token and shown from a blob URL.
export function useFileUrl(fileId) {
  const api = useApi();
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!fileId) return setUrl("");
    let blobUrl = "";
    api("get", `/files/${fileId}`, undefined, { responseType: "blob" }).then((blob) => { blobUrl = URL.createObjectURL(blob); setUrl(blobUrl); }).catch(() => setUrl(""));
    return () => blobUrl && URL.revokeObjectURL(blobUrl);
  }, [api, fileId]);
  return url;
}

export const money = (n) => `₹${Math.round(n || 0).toLocaleString("en-IN")}`;
export const shortDate = (iso) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—");
export const timeAgo = (iso) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso)) / 60000));
  if (mins < 60) return `${mins} min ago`;
  if (mins < 1440) return `${Math.round(mins / 60)} hr ago`;
  return shortDate(iso);
};
export const todayIso = () => new Date(Date.now() + 5.5 * 3600000).toISOString().slice(0, 10);

export function downloadCsv(filename, rows) {
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  const endRow = () => { row.push(cell); cell = ""; if (row.some((c) => c.trim())) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; endRow(); }
    else cell += ch;
  }
  endRow();
  const [head = [], ...body] = rows;
  const keys = head.map((h) => h.replace(/^\ufeff/, "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "_"));
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[i] ?? ""])));
}

// Teachers only see the classes assigned to them; everyone else sees all classes.
// Class after passing, as the server decides it: "" = passed out, null = Class 10 with no stream chosen yet.
export const nextClass = (c, stream, classes) => (c.startsWith("Class 12") ? "" : c.startsWith("Class 11") ? c.replace("Class 11", "Class 12") : c === "Class 10" ? (stream ? `Class 11 ${stream}` : null) : classes[classes.indexOf(c) + 1]);
export const classOptions = (meta) => (meta.my_classes ? [...new Set(meta.my_classes.map((c) => c.class_name))] : meta.classes);
export const sectionOptions = (meta, className) => (meta.my_classes ? meta.my_classes.filter((c) => c.class_name === className).map((c) => c.section) : meta.sections);
export const firstClass = (meta) => (meta.my_classes ? meta.my_classes[0] || { class_name: "", section: "" } : { class_name: "Class 1", section: "A" });

import { useCallback, useEffect, useState } from "react";
import { useAuth } from "@clerk/react";
import axios from "axios";

const API = `${process.env.REACT_APP_BACKEND_URL}/api/erp`;

// Every ERP call carries the signed-in user's session token; the server decides what is allowed.
export function useApi() {
  const { getToken } = useAuth();
  return useCallback(async (method, path, data, config = {}) => {
    const res = await axios({ method, url: `${API}${path}`, data, ...config, headers: { Authorization: `Bearer ${await getToken()}` } });
    return res.data;
  }, [getToken]);
}

export const errorText = (err) => {
  const detail = err?.response?.data?.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail)) return detail.map((d) => `${d.loc?.slice(-1)[0]}: ${d.msg}`).join(", ");
  return "Something went wrong. Please try again.";
};

// Loads GET data and reloads when `path` changes or reload() is called.
export function useLoad(path) {
  const api = useApi();
  const [state, setState] = useState({ data: null, error: "" });
  const reload = useCallback(() => {
    if (!path) return;
    api("get", path).then((data) => setState({ data, error: "" })).catch((err) => setState({ data: null, error: errorText(err) }));
  }, [api, path]);
  useEffect(reload, [reload]);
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

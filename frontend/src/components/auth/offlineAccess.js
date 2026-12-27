import { createContext, useContext, useState } from "react";

const STORAGE_KEY = "soe-erp-offline-access-v1";
export const OfflineSessionContext = createContext(null);
export const useOfflineSession = () => useContext(OfflineSessionContext);

function readRecord() {
  try {
    const record = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || "null");
    return record?.salt && record?.verifier && record?.me?.user_id && record?.meta ? record : null;
  } catch {
    return null;
  }
}

function toHex(bytes) {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromHex(value) {
  return new Uint8Array((value.match(/.{1,2}/g) || []).map((byte) => parseInt(byte, 16)));
}

async function deriveVerifier(pin, salt) {
  const material = await window.crypto.subtle.importKey("raw", new TextEncoder().encode(pin), "PBKDF2", false, ["deriveBits"]);
  return window.crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, material, 256);
}

export function hasOfflineAccess() {
  return Boolean(readRecord());
}

export async function enableOfflineAccess(pin, me, meta) {
  if (!/^\d{8,12}$/.test(pin)) throw new Error("PIN must contain 8 to 12 digits.");
  if (!me?.user_id || !meta) throw new Error("Load your ERP profile online before enabling offline access.");
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const verifier = await deriveVerifier(pin, salt);
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify({
    salt: toHex(salt),
    verifier: toHex(verifier),
    me,
    meta,
    updatedAt: new Date().toISOString(),
  }));
}

export function rememberOfflineProfile(me, meta) {
  const record = readRecord();
  if (!record || !me?.user_id || !meta || record.me.user_id !== me.user_id) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...record, me, meta, updatedAt: new Date().toISOString() }));
  } catch {
    // Keep the last successful offline profile if the browser storage limit is reached.
  }
}

export async function verifyOfflinePin(pin) {
  const record = readRecord();
  if (!record || !/^\d{8,12}$/.test(pin)) return null;
  const verifier = await deriveVerifier(pin, fromHex(record.salt));
  const actual = new Uint8Array(verifier);
  const expected = fromHex(record.verifier);
  let difference = actual.length ^ expected.length;
  for (let i = 0; i < Math.min(actual.length, expected.length); i++) difference |= actual[i] ^ expected[i];
  if (difference !== 0) return null;
  return { active: true, userId: record.me.user_id, me: record.me, meta: record.meta };
}

export function OfflineUnlock({ config, onUnlock }) {
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const session = await verifyOfflinePin(pin);
      if (!session) {
        setError("PIN is incorrect, or offline access has not been enabled on this PC.");
        return;
      }
      onUnlock(session);
    } catch {
      setError("This browser cannot unlock offline storage. Connect to the internet and try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!config) return <main style={{ padding: 32, maxWidth: 480, margin: "10vh auto", fontFamily: "sans-serif" }}>
    <h1>ERP offline unlock</h1><p>Connect to the internet once, sign in, and enable Offline Access from the ERP header.</p>
  </main>;

  return <main style={{ padding: 32, maxWidth: 420, margin: "10vh auto", borderRadius: 18, background: "white", boxShadow: "0 12px 40px #0002", fontFamily: "sans-serif" }}>
    <h1 style={{ color: "#12314b" }}>School of Ethics ERP</h1>
    <p>Enter this PC’s Offline PIN to open saved ERP data.</p>
    <form onSubmit={submit}>
      <label style={{ display: "grid", gap: 8 }}>Offline PIN
        <input type="password" inputMode="numeric" autoComplete="off" minLength={8} maxLength={12} pattern="[0-9]{8,12}" value={pin} onChange={(event) => setPin(event.target.value)} required style={{ padding: 14, border: "1px solid #b7cde0", borderRadius: 10, fontSize: 20, letterSpacing: 4 }} />
      </label>
      {error && <p role="alert" style={{ color: "#b42318" }}>{error}</p>}
      <button type="submit" disabled={busy} style={{ marginTop: 16, width: "100%", padding: 14, border: 0, borderRadius: 10, background: "#1583d8", color: "white", fontWeight: 700 }}>{busy ? "Unlocking…" : "Unlock offline ERP"}</button>
    </form>
    <p style={{ color: "#61788b", fontSize: 13 }}>Internet is required again to verify your Clerk account and sync saved changes.</p>
  </main>;
}

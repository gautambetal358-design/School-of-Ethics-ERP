import { useEffect, useRef, useState } from "react";
import { UserButton } from "@clerk/react";
import jsQR from "jsqr";
import { AlertTriangle, Bus, CheckCircle2, Flag, MapPin, Play, QrCode, School, Square, Undo2, X } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { errorText, useApi, useLoad } from "@/erp/api";
import { BlobImg } from "@/erp/AppCommon";
import { InstallButton } from "@/erp/Install";
import { Card, Empty, Field, Loading, LOGO } from "@/erp/ui";

export const vanClock = (iso) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : "—");
export const TRIP = { pickup: "Morning Pick-up", drop: "Afternoon Drop" };
const NO_GPS = "Location is off. Turn on location on this phone and allow it for this app.";
// One position from the phone (null when location is off or takes more than 12 seconds).
const whereNow = () => new Promise((done) => {
  if (!navigator.geolocation) return done(null);
  navigator.geolocation.getCurrentPosition((p) => done({ lat: p.coords.latitude, lng: p.coords.longitude, speed: p.coords.speed >= 0 ? p.coords.speed : null }), () => done(null), { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 });
});

// Sends the van's position every few seconds while the trip runs and keeps the screen awake.
function useTracking(tripId, running) {
  const api = useApi();
  const [gps, setGps] = useState({ ok: null, at: "" });
  const spot = useRef(null);
  useEffect(() => {
    if (!running || !navigator.geolocation) { if (running) setGps({ ok: false, at: "" }); return undefined; }
    let sent = 0;
    let lock;
    const keepAwake = () => navigator.wakeLock?.request("screen").then((l) => { lock = l; }).catch(() => {});
    keepAwake();
    document.addEventListener("visibilitychange", keepAwake);
    const watch = navigator.geolocation.watchPosition((p) => {
      spot.current = { lat: p.coords.latitude, lng: p.coords.longitude, speed: p.coords.speed >= 0 ? p.coords.speed : null };
      if (Date.now() - sent < 8000) return;
      sent = Date.now();
      api("post", `/transport/trips/${tripId}/location`, spot.current).then(() => setGps({ ok: true, at: new Date().toISOString() })).catch(() => setGps((g) => ({ ...g, ok: false })));
    }, () => setGps({ ok: false, at: "" }), { enableHighAccuracy: true, maximumAge: 4000, timeout: 20000 });
    return () => { navigator.geolocation.clearWatch(watch); document.removeEventListener("visibilitychange", keepAwake); lock?.release().catch(() => {}); };
  }, [api, tripId, running]);
  return { gps, spot };
}

// Reads the QR on a student ID card with the back camera.
function Scanner({ onCode, onClose }) {
  const video = useRef(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let stream;
    let closed = false;
    let lastCode = "";
    let lastAt = 0;
    const canvas = document.createElement("canvas");
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: "environment" }, audio: false })
      .then((s) => { stream = s; if (closed) return s.getTracks().forEach((t) => t.stop()); video.current.srcObject = s; })
      .catch(() => setError("The camera could not be opened. Allow camera permission for this app, or tap the student in the list."));
    if (!navigator.mediaDevices) setError("This browser cannot open the camera. Tap the student in the list.");
    const timer = setInterval(() => {
      const v = video.current;
      if (!v || !v.videoWidth) return;
      canvas.width = v.videoWidth; canvas.height = v.videoHeight;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.drawImage(v, 0, 0);
      const found = jsQR(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      if (!found?.data || (found.data === lastCode && Date.now() - lastAt < 4000)) return;
      lastCode = found.data; lastAt = Date.now();
      onCode(found.data);
    }, 300);
    return () => { closed = true; clearInterval(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [onCode]);
  return (
    <div className="erp-selfie" data-testid="driver-scanner">
      {error ? <p className="err">{error}</p> : <div className="frame qr"><video ref={video} autoPlay playsInline muted /></div>}
      <p>Hold the QR code of the student's ID card inside the frame. Each scan marks that student as boarded.</p>
      <button type="button" className="erp-btn ghost ap-wide" onClick={onClose} data-testid="driver-scanner-close"><X size={16} /> Close Scanner</button>
    </div>
  );
}

function Delay({ tripId, onDone, onClose }) {
  const api = useApi();
  const [form, setForm] = useState({ minutes: 15, reason: "" });
  const send = async (e) => {
    e.preventDefault();
    try { onDone(await api("post", `/transport/trips/${tripId}/delay`, { minutes: Number(form.minutes), reason: form.reason })); toast.success("Parents and teachers have been told about the delay"); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div className="erp-modal" data-testid="driver-delay-dialog"><form onSubmit={send}>
      <header><h2>Report a Delay</h2><button type="button" className="erp-btn ghost" onClick={onClose}>Close</button></header>
      <div className="erp-fields" style={{ marginTop: 14 }}>
        <Field label="Late by (minutes)" required><select value={form.minutes} onChange={(e) => setForm({ ...form, minutes: e.target.value })} data-testid="driver-delay-minutes">{[5, 10, 15, 20, 30, 45, 60, 90].map((m) => <option key={m}>{m}</option>)}</select></Field>
        <Field label="Reason" required wide><input required minLength={3} maxLength={160} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="e.g. Traffic, road closed, tyre puncture" data-testid="driver-delay-reason" /></Field>
      </div>
      <div className="erp-formactions"><button className="erp-btn" data-testid="driver-delay-send">Tell Parents &amp; Teachers</button></div>
    </form></div>
  );
}

function Trip({ trip, setTrip, reload }) {
  const api = useApi();
  const running = trip.status === "running";
  const { gps, spot } = useTracking(trip.id, running);
  const [scan, setScan] = useState(false);
  const [delay, setDelay] = useState(false);
  const [busy, setBusy] = useState("");
  const here = async () => spot.current || (await whereNow()) || {};
  const call = async (key, path, body, done) => {
    setBusy(key);
    try { const out = await api("post", `/transport/trips/${trip.id}/${path}`, body); done ? done(out) : setTrip(out); } catch (err) { toast.error(errorText(err)); }
    setBusy("");
  };
  const board = async (body) => call(body.student_id || "scan", "board", { ...body, ...(await here()) }, (out) => { setTrip(out.trip); out.already ? toast.info(`${out.student.name} is already marked as boarded`) : toast.success(`${out.student.name} boarded. Parent informed.`); });
  const onCode = useRef(null);
  onCode.current = (code) => board({ code });
  const scanned = useRef((code) => onCode.current(code)).current;
  const start = async () => {
    const at = await whereNow();
    if (!at) return toast.error(NO_GPS);
    call("start", "start", at, (out) => { setTrip(out); toast.success("Trip started. Keep this screen open so parents can see the van."); });
  };
  const end = async () => {
    if (!window.confirm("End this trip? Tracking stops and the trip is closed.")) return;
    call("end", "end", await here(), () => { toast.success("Trip ended"); reload(); });
  };
  const waiting = trip.riders.filter((r) => !r.boarded_at);
  const onVan = trip.riders.filter((r) => r.boarded_at && !r.dropped_at);
  return (
    <>
      <Card testid="driver-trip-card">
        <p className={`ap-state ${running ? "on" : ""}`} data-testid="driver-trip-status"><b>{TRIP[trip.kind]}</b> · {running ? `Trip started at ${vanClock(trip.started_at)}` : "Boarding. Trip not started yet."}</p>
        <div className="pr-att dr"><div><span>Boarded</span><b data-testid="driver-boarded-count">{trip.boarded} / {trip.total}</b></div><div><span>On the van</span><b>{onVan.length}</b></div><div><span>{trip.kind === "pickup" ? "Reached School" : "Dropped"}</span><b>{trip.kind === "pickup" ? vanClock(trip.reached_school_at) : trip.riders.filter((r) => r.dropped_at).length}</b></div></div>
        {running && <p className="erp-note" data-testid="driver-gps-status" style={gps.ok === false ? { color: "#c2410c" } : undefined}>{gps.ok === false ? NO_GPS : gps.at ? `GPS on · last sent ${vanClock(gps.at)}. Keep this screen open during the journey.` : "Finding the van's location…"}</p>}
        {!running && <button className="erp-btn green ap-wide" onClick={start} disabled={busy === "start"} data-testid="driver-start-button"><Play size={18} /> {busy === "start" ? "Starting…" : "Start Trip"}</button>}
        {running && trip.kind === "pickup" && !trip.reached_school_at && <button className="erp-btn green ap-wide" disabled={busy === "school"} onClick={async () => call("school", "reached-school", await here(), (out) => { setTrip(out); toast.success("Reached school. Parents informed."); })} data-testid="driver-reached-school-button"><School size={18} /> Reached School</button>}
        <div className="erp-inline" style={{ marginTop: 12 }}><button className="erp-btn ghost" onClick={() => setDelay(true)} data-testid="driver-delay-button"><AlertTriangle size={16} /> Report Delay</button>
          <button className="erp-btn uc-off" onClick={end} disabled={busy === "end"} data-testid="driver-end-button"><Square size={16} /> End Trip</button></div>
      </Card>
      {running && trip.stops.length > 0 && <Card className="flush" title="Stops" icon={MapPin} testid="driver-stops-card"><ul className="ap-rows">{trip.stops.map((s) => { const n = trip.riders.filter((r) => r.stop_id === s.id && (trip.kind === "drop" ? r.boarded_at && !r.dropped_at : !r.boarded_at)).length; return (
        <li key={s.id} data-testid={`driver-stop-${s.name}`}><span><b>{s.name}</b><small>{trip.stops_reached[s.id] ? `Reached ${vanClock(trip.stops_reached[s.id])}` : trip.kind === "drop" ? `${n} to drop here` : `${n} waiting here`}</small></span>
          <button className="erp-btn sm" disabled={busy === s.id} onClick={async () => call(s.id, "reached-stop", { stop_id: s.id, ...(await here()) }, (out) => { setTrip(out); toast.success(trip.kind === "drop" ? `Reached ${s.name}. Parents informed.` : `Reached ${s.name}`); })} data-testid={`driver-reached-stop-${s.name}`}><Flag size={14} /> Reached Stop</button></li>); })}</ul></Card>}
      {(trip.kind === "pickup" ? !trip.reached_school_at : !running) && <Card className="flush" title={`Students to Board (${waiting.length})`} icon={Bus} testid="driver-waiting-card"
        action={!scan && <button className="erp-btn sm" onClick={() => setScan(true)} data-testid="driver-scan-button"><QrCode size={14} /> Scan ID Card</button>}>
        {scan && <div style={{ padding: "0 18px 14px" }}><Scanner onCode={scanned} onClose={() => setScan(false)} /></div>}
        {waiting.length ? <ul className="ap-rows">{waiting.map((r) => <li key={r.id} data-testid={`driver-student-${r.admission_no}`}><BlobImg path="" name={r.name} /><span><b>{r.name}</b><small>{r.class_name} - {r.section}{r.stop ? ` · ${r.stop}` : ""}</small></span>
          <button className="erp-btn sm" disabled={busy === r.id} onClick={() => board({ student_id: r.id })} data-testid={`driver-board-${r.admission_no}`}>Student Boarded</button></li>)}</ul> : <Empty>Every student on the list has boarded.</Empty>}
      </Card>}
      <Card className="flush" title={`Boarded (${trip.boarded})`} icon={CheckCircle2} testid="driver-boarded-card">
        {trip.boarded ? <ul className="ap-rows">{trip.riders.filter((r) => r.boarded_at).map((r) => <li key={r.id} data-testid={`driver-boarded-${r.admission_no}`}><BlobImg path="" name={r.name} /><span><b>{r.name}</b><small>Boarded {vanClock(r.boarded_at)}{r.dropped_at ? ` · dropped ${vanClock(r.dropped_at)}` : r.stop ? ` · ${r.stop}` : ""}</small></span>
          {!running && <button className="erp-icon" onClick={() => window.confirm(`${r.name} did not board? The parent will be told it was a mistake.`) && call(r.id, "unboard", { student_id: r.id })} aria-label="Undo boarding" data-testid={`driver-unboard-${r.admission_no}`}><Undo2 size={16} /></button>}</li>)}</ul> : <Empty>No student has boarded yet.</Empty>}
      </Card>
      {delay && <Delay tripId={trip.id} onClose={() => setDelay(false)} onDone={(out) => { setTrip(out); setDelay(false); }} />}
    </>
  );
}

// The whole app of a van driver: assigned van, boarding, Start Trip, live GPS, Reached Stop / School and End Trip.
export function DriverApp({ me }) {
  const api = useApi();
  const { data, error, reload } = useLoad("/transport/driver");
  const [trip, setTrip] = useState(null);
  useEffect(() => setTrip(data?.trip || null), [data]);
  const open = async (kind) => { try { setTrip(await api("post", "/transport/trips", { kind })); } catch (err) { toast.error(errorText(err)); } };
  return (
    <div className="erp erp-portal ap-parent ap-navy" data-testid="driver-app"><div className="erp-main">
      <header className="erp-top"><img src={LOGO} alt="School of Ethics" className="ap-logo" /><span className="ap-school"><b>School of Ethics, Kangaon</b><small>Van Driver</small></span><span style={{ flex: 1 }} /><InstallButton /><UserButton /></header>
      <main className="erp-content"><section className="ap-screen">
        {!data ? (error ? <div className="erp-card" data-testid="driver-no-van"><h2 style={{ marginTop: 0 }}>Hello, {me.name || "Driver"}</h2><p>{error}</p><button className="erp-btn ghost" onClick={reload}>Check again</button></div> : <Loading />) : <>
          <div className="ap-profile" data-testid="driver-van-card"><span className="ap-face lg"><Bus size={34} /></span><div><small>Hello, {me.name || "Driver"}</small><h1>{data.van.name}</h1><p>{data.van.vehicle_no || "Vehicle no. not saved"} · {data.van.riders} students · {data.van.stops.length} stops</p></div></div>
          {trip ? <Trip trip={trip} setTrip={setTrip} reload={reload} /> : <>
            <Card title="Start a Journey" icon={Play} testid="driver-open-card"><p className="erp-note" style={{ marginTop: 0 }}>Choose the journey, mark the students who board, then tap Start Trip.</p>
              <div className="erp-inline"><button className="erp-btn ap-wide" onClick={() => open("pickup")} data-testid="driver-open-pickup">Morning Pick-up</button><button className="erp-btn ap-wide" onClick={() => open("drop")} data-testid="driver-open-drop">Afternoon Drop</button></div></Card>
            <Card className="flush" title="Today's Finished Trips" testid="driver-today-card">{data.today.length ? <ul className="ap-rows">{data.today.map((t) => <li key={t.id}><span><b>{TRIP[t.kind]}</b><small>{vanClock(t.started_at)} to {vanClock(t.ended_at)} · {t.boarded} students</small></span></li>)}</ul> : <Empty>No trips finished today.</Empty>}</Card>
          </>}
        </>}
      </section></main>
      <footer className="ap-footer"><b>School of Ethics, Kangaon</b><em>Generation Making</em></footer>
    </div><Toaster position="top-center" richColors /></div>
  );
}

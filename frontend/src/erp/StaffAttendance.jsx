import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, LogIn, LogOut, MapPin, RefreshCw, ScanFace, ShieldCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { errorText, shortDate, todayIso, useApi, useLoad } from "@/erp/api";
import { Card, Empty, Field, Loading, PageHead } from "@/erp/ui";

export const clock = (iso) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit" });
const mapLink = (p) => `https://www.google.com/maps?q=${p.lat},${p.lng}`;

const GEO_ERRORS = { 1: "Location permission is blocked. Allow location for this app in your phone settings.", 2: "Your location could not be found. Turn on GPS and try again.", 3: "Finding your location took too long. Try again near a window or outside." };
const findLocation = () => new Promise((resolve, reject) => {
  if (!navigator.geolocation) return reject(new Error("This phone does not share its location with the app."));
  navigator.geolocation.getCurrentPosition((pos) => resolve(pos.coords), (err) => reject(new Error(GEO_ERRORS[err.code] || "Your location could not be found.")), { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
});

// Live front-camera view. Photos can only be taken here, never picked from the gallery.
export function Selfie({ label, busy, onShot, onCancel, facing = "user", hint = "Hold the phone at eye level. Only your face should be in the oval." }) {
  const video = useRef(null);
  const [error, setError] = useState("");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let stream;
    let closed = false;
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: facing, width: { ideal: 720 }, height: { ideal: 720 } }, audio: false })
      .then((s) => { stream = s; if (closed) return s.getTracks().forEach((t) => t.stop()); video.current.srcObject = s; })
      .catch(() => setError("The camera could not be opened. Allow camera permission for this app and try again."));
    if (!navigator.mediaDevices) setError("This browser cannot open the camera.");
    return () => { closed = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, [facing]);
  const shoot = () => {
    const v = video.current;
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    canvas.getContext("2d").drawImage(v, 0, 0);
    canvas.toBlob((blob) => onShot(blob), "image/jpeg", 0.85);
  };
  return (
    <div className="erp-selfie" data-testid="selfie-camera">
      {error ? <p className="err" data-testid="selfie-error">{error}</p> : <div className="frame"><video ref={video} autoPlay playsInline muted onLoadedData={() => setReady(true)} /><span /></div>}
      <p>{hint}</p>
      <div className="erp-inline">
        <button type="button" className="erp-btn ghost" onClick={onCancel} disabled={busy} data-testid="selfie-cancel-button">Cancel</button>
        <button type="button" className="erp-btn" onClick={shoot} disabled={busy || !ready || !!error} data-testid="selfie-capture-button"><Camera size={16} /> {busy ? "Checking…" : label}</button>
      </div>
    </div>
  );
}

function Stamp({ title, icon: Icon, stamp }) {
  return (
    <div className={`erp-stamp ${stamp ? "done" : ""}`} data-testid={`my-attendance-${title.toLowerCase().replace(" ", "-")}`}>
      <span><Icon size={16} /> {title}</span>
      <b>{stamp ? clock(stamp.time) : "—"}</b>
      {stamp && <a href={mapLink(stamp)} target="_blank" rel="noreferrer"><MapPin size={13} /> {stamp.distance_m == null ? "View location" : `${stamp.distance_m} m from school`}</a>}
    </div>
  );
}

// ---------- Staff and teachers: my check-in / check-out ----------
export function MyAttendance() {
  const api = useApi();
  const { data, error, reload } = useLoad("/staff-attendance/me");
  const [camera, setCamera] = useState("");  // "", "register", "in", "out"
  const [busy, setBusy] = useState(false);
  const [matched, setMatched] = useState(null);  // the person the last selfie was matched to
  if (!data) return <Loading error={error} />;
  const { today } = data;
  const next = !today ? "in" : !today.out ? "out" : "";

  const submit = async (blob) => {
    setBusy(true);
    try {
      const body = new FormData();
      body.append("file", blob, "selfie.jpg");
      if (camera === "register") {
        await api("post", "/staff-attendance/face", body);
        toast.success("Your face is registered. You can now mark attendance.");
      } else {
        const where = await findLocation();
        body.append("kind", camera); body.append("lat", where.latitude); body.append("lng", where.longitude); body.append("accuracy", Math.round(where.accuracy || 0));
        const row = await api("post", "/staff-attendance/mark", body);
        toast.success(`${camera === "in" ? "Checked in" : "Checked out"} at ${clock(row[camera].time)}`);
        setMatched({ ...row, kind: camera });
      }
      setCamera(""); reload();
    } catch (err) { toast.error(err.response ? errorText(err) : err.message); } finally { setBusy(false); }
  };

  return (
    <div data-testid="erp-my-attendance">
      <PageHead icon={ScanFace} title="My Attendance" text="Check in and check out with your face and location" />
      {camera ? (
        <Card title={{ register: "Register Your Face", in: "Check In", out: "Check Out" }[camera]} testid="my-attendance-camera-card">
          <Selfie label={{ register: "Save My Face", in: "Check In Now", out: "Check Out Now" }[camera]} busy={busy} onShot={submit} onCancel={() => setCamera("")} />
        </Card>
      ) : !data.registered ? (
        <Card title="One-Time Face Registration" icon={ShieldCheck} testid="my-attendance-register-card">
          <p className="erp-note" style={{ marginTop: 0 }}>Before your first attendance, register your face once. Every check-in and check-out selfie is then matched to it. Only the administrator can reset it later.</p>
          <button className="erp-btn big" onClick={() => setCamera("register")} data-testid="my-attendance-register-button"><ScanFace size={18} /> Register My Face</button>
        </Card>
      ) : (
        <Card title={`Today · ${shortDate(data.date)}`} testid="my-attendance-today-card">
          <div className="erp-stamps"><Stamp title="Check In" icon={LogIn} stamp={today?.in} /><Stamp title="Check Out" icon={LogOut} stamp={today?.out} /></div>
          {next ? <button className={`erp-btn big ${next === "out" ? "orange" : "green"}`} onClick={() => setCamera(next)} data-testid={`my-attendance-${next}-button`}><Camera size={18} /> {next === "in" ? "Check In with Selfie" : "Check Out with Selfie"}</button>
            : <p className="erp-done" data-testid="my-attendance-complete"><CheckCircle2 size={18} /> Attendance complete for today.</p>}
          <p className="erp-note">{data.campus.restrict ? `Attendance can be marked only within ${data.campus.radius_m} m of the school. ` : ""}Your selfie, the exact time and your location are saved and shown to the administrator.</p>
        </Card>
      )}
      {matched && !camera && <Card title="Face Matched" icon={ShieldCheck} testid="my-attendance-matched">
        <div className="ap-profile"><Photo path={`/staff-attendance/faces/${matched.user_id}/photo`} alt={`${matched.name} registered face`} />
          <div><h1>{matched.name}</h1><p>{[matched.employee_no, matched.designation || (matched.role === "teacher" ? "Teacher" : "Office staff")].filter(Boolean).join(" · ")}</p><p>{matched.email}</p></div></div>
        <p className="ap-ok" data-testid="my-attendance-matched-status"><CheckCircle2 size={22} /><span><b>{matched.kind === "in" ? "Checked In" : "Checked Out"}</b>{clock(matched[matched.kind].time)}{matched[matched.kind].distance_m != null ? ` · ${matched[matched.kind].distance_m} m from the school` : ""}</span></p>
      </Card>}
      <Card title="My Last 30 Days" className="flush" testid="my-attendance-history">
        {data.recent.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Date</th><th>Check In</th><th>Check Out</th></tr></thead>
          <tbody>{data.recent.map((r) => <tr key={r.id}><td>{shortDate(r.date)}</td><td>{clock(r.in.time)}</td><td>{r.out ? clock(r.out.time) : "—"}</td></tr>)}</tbody></table></div> : <Empty>No attendance marked yet.</Empty>}
      </Card>
    </div>
  );
}

// ---------- Administrator: everyone's attendance ----------
function Photo({ path, alt }) {
  const api = useApi();
  const [url, setUrl] = useState("");
  const [big, setBig] = useState(false);
  useEffect(() => {
    let blobUrl = "";
    api("get", path, undefined, { responseType: "blob" }).then((blob) => { blobUrl = URL.createObjectURL(blob); setUrl(blobUrl); }).catch(() => setUrl(""));
    return () => blobUrl && URL.revokeObjectURL(blobUrl);
  }, [api, path]);
  if (!url) return <span className="erp-selfie-thumb empty" />;
  return <><button type="button" className="erp-selfie-thumb" onClick={() => setBig(true)} aria-label={`Open ${alt}`}><img src={url} alt={alt} /></button>
    {big && <div className="erp-modal" onClick={() => setBig(false)} data-testid="selfie-large"><img src={url} alt={alt} className="erp-selfie-large" /></div>}</>;
}

function StampCell({ row, kind }) {
  const stamp = row[kind];
  if (!stamp) return <td>—</td>;
  return (
    <td><div className="erp-stampcell" data-testid={`staff-attendance-${kind}-${row.id}`}>
      <Photo path={`/staff-attendance/${row.id}/photo/${kind}`} alt={`${row.name} ${kind === "in" ? "check-in" : "check-out"} selfie`} />
      <div><b>{clock(stamp.time)}</b>
        <a href={mapLink(stamp)} target="_blank" rel="noreferrer"><MapPin size={13} /> {stamp.lat.toFixed(5)}, {stamp.lng.toFixed(5)}</a>
        {stamp.distance_m != null && <span className={`erp-badge ${stamp.inside_campus ? "active" : "overdue"}`}>{stamp.inside_campus ? "In campus" : "Outside"} · {stamp.distance_m} m</span>}</div>
    </div></td>
  );
}

export function CampusCard({ campus, reload }) {
  const api = useApi();
  const [form, setForm] = useState(campus);
  const [finding, setFinding] = useState(false);
  const here = async () => {
    setFinding(true);
    try { const c = await findLocation(); setForm((f) => ({ ...f, lat: Number(c.latitude.toFixed(6)), lng: Number(c.longitude.toFixed(6)) })); toast.success("Location found. Press Save to keep it."); }
    catch (err) { toast.error(err.message); } finally { setFinding(false); }
  };
  const save = async (e) => {
    e.preventDefault();
    try { await api("put", "/staff-attendance/campus", { ...form, lat: form.lat === "" ? null : form.lat, lng: form.lng === "" ? null : form.lng, radius_m: Number(form.radius_m) }); toast.success("School location saved"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  const num = (k) => ({ type: "number", step: "any", value: form[k] ?? "", onChange: (e) => setForm({ ...form, [k]: e.target.value === "" ? null : Number(e.target.value) }), "data-testid": `campus-${k}-input` });
  return (
    <Card title="School Location" icon={MapPin} testid="campus-card">
      <form onSubmit={save}>
        <p className="erp-note" style={{ marginTop: 0 }}>Stand inside the school and press “Use my current location”. Every attendance then shows its distance from the school.</p>
        <div className="erp-fields">
          <Field label="Latitude"><input {...num("lat")} placeholder="e.g. 20.553100" /></Field>
          <Field label="Longitude"><input {...num("lng")} placeholder="e.g. 78.842300" /></Field>
          <Field label="Allowed distance from school (metres)"><input {...num("radius_m")} min={30} max={5000} required /></Field>
          <Field label="Where can staff mark attendance?"><select value={form.restrict ? "1" : "0"} onChange={(e) => setForm({ ...form, restrict: e.target.value === "1" })} data-testid="campus-restrict-select"><option value="0">Anywhere (location is only recorded)</option><option value="1">Only inside the school campus</option></select></Field>
        </div>
        <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={here} disabled={finding} data-testid="campus-here-button"><MapPin size={15} /> {finding ? "Finding…" : "Use my current location"}</button><button className="erp-btn" data-testid="campus-save-button">Save</button></div>
      </form>
    </Card>
  );
}

export function StaffAttendance() {
  const api = useApi();
  const [range, setRange] = useState({ date_from: todayIso(), date_to: todayIso() });
  const { data, error, reload } = useLoad(`/staff-attendance?${new URLSearchParams(range)}`);
  if (!data) return <Loading error={error} />;
  const set = (k) => (e) => setRange(k === "date_from" && e.target.value > range.date_to ? { date_from: e.target.value, date_to: e.target.value } : { ...range, [k]: e.target.value });
  const reset = async (p) => {
    if (!window.confirm(`Reset the registered face of ${p.name || p.email}? They will have to register again before marking attendance.`)) return;
    try { await api("delete", `/staff-attendance/faces/${p.user_id}`); toast.success("Face reset"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div data-testid="erp-staff-attendance">
      <PageHead icon={Users} title="Staff Attendance" text="Check-in and check-out of teachers and staff with selfie, exact time and location"><button className="erp-btn ghost" onClick={reload} data-testid="staff-attendance-refresh"><RefreshCw size={15} /> Refresh</button></PageHead>
      <div className="erp-filters">
        <input type="date" value={range.date_from} max={todayIso()} onChange={set("date_from")} data-testid="staff-attendance-from" />
        <input type="date" value={range.date_to} min={range.date_from} max={todayIso()} onChange={set("date_to")} data-testid="staff-attendance-to" />
      </div>
      <Card className="flush" title={`${data.rows.length} attendance record${data.rows.length === 1 ? "" : "s"}`} testid="staff-attendance-card">
        {data.rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="staff-attendance-table"><thead><tr><th>Date</th><th>Name</th><th>Check In</th><th>Check Out</th></tr></thead>
          <tbody>{data.rows.map((r) => <tr key={r.id} data-testid={`staff-attendance-row-${r.id}`}><td>{shortDate(r.date)}</td><td><b>{r.name}</b><small style={{ display: "block" }}>{[r.employee_no, r.designation || (r.role === "teacher" ? "Teacher" : "Office staff")].filter(Boolean).join(" · ")}</small></td><StampCell row={r} kind="in" /><StampCell row={r} kind="out" /></tr>)}</tbody></table></div>
          : <Empty>No one has marked attendance for these dates.</Empty>}
      </Card>
      {data.not_marked.length > 0 && <Card title={`Not marked on ${shortDate(data.date_from)} (${data.not_marked.length})`} testid="staff-attendance-missing"><div className="erp-chips">{data.not_marked.map((p) => <span key={p.user_id}>{p.name || p.email}</span>)}</div></Card>}
      <div className="erp-grid two">
        <CampusCard campus={data.campus} reload={reload} />
        <Card title="Registered Faces" icon={ScanFace} className="flush" testid="faces-card">
          {data.people.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Person</th><th>Face</th><th /></tr></thead>
            <tbody>{data.people.map((p) => <tr key={p.user_id}><td><b>{p.name || p.email}</b><small style={{ display: "block" }}>{p.email}</small></td>
              <td>{p.face_registered_at ? <div className="erp-stampcell" style={{ minWidth: 0 }}><Photo path={`/staff-attendance/faces/${p.user_id}/photo`} alt={`${p.name || p.email} registered face`} /><small>since {shortDate(p.face_registered_at)}</small></div> : <span className="erp-badge on-hold">Not registered</span>}</td>
              <td>{p.face_registered_at && <button className="erp-btn ghost" onClick={() => reset(p)} data-testid={`face-reset-${p.user_id}`}>Reset</button>}</td></tr>)}</tbody></table></div>
            : <Empty>No office staff or teacher accounts yet. Give people a role on the Users page.</Empty>}
        </Card>
      </div>
    </div>
  );
}

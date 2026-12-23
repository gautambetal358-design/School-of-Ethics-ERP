import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { AlertTriangle, Bus, MapPin, Pencil, Phone, Plus, Save, Search, Trash2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { errorText, shortDate, todayIso, useApi, useLoad } from "@/erp/api";
import { TRIP, vanClock } from "@/erp/DriverApp";
import { VanMap } from "@/erp/VanMap";
import { Card, Empty, Field, Loading, PageHead } from "@/erp/ui";

const STATUS = { boarding: ["Boarding", "on-hold"], running: ["On the way", "active"], ended: ["Trip ended", "inactive"] };
export const usePolling = (reload, seconds = 10) => useEffect(() => { const t = setInterval(reload, seconds * 1000); return () => clearInterval(t); }, [reload, seconds]);

export function TripFacts({ trip }) {
  const late = trip.delays?.[trip.delays.length - 1];
  return (
    <>
      <div className="pr-att dr"><div><span>Departure</span><b data-testid="van-departure">{vanClock(trip.started_at)}</b></div>
        <div><span>{trip.status === "running" && trip.eta_min ? `Est. arrival at ${trip.eta_to}` : trip.kind === "pickup" ? "Reached school" : "Trip ended"}</span><b data-testid="van-eta">{trip.status === "running" && trip.eta_min ? `${trip.eta_min} min` : vanClock(trip.kind === "pickup" ? trip.reached_school_at : trip.ended_at)}</b></div>
        <div><span>Last location</span><b>{trip.last ? vanClock(trip.last.at) : "—"}</b></div></div>
      {trip.stale && <p className="erp-note" style={{ color: "#c2410c" }} data-testid="van-stale"><AlertTriangle size={15} /> The van's location has not updated for a few minutes. The driver's phone may be locked or out of network.</p>}
      {late && <p className="erp-note" style={{ color: "#c2410c" }} data-testid="van-delay"><AlertTriangle size={15} /> Delay reported at {vanClock(late.at)}: about {late.minutes} minutes late. {late.reason}</p>}
    </>
  );
}

// ---------- Live tracking (staff and teachers: every van) ----------
function Live() {
  const { data, error, reload } = useLoad("/transport/live");
  const [open, setOpen] = useState("");
  usePolling(reload);
  if (!data) return <Loading error={error} />;
  if (!data.vans.length) return <Empty>No vans have been added yet.</Empty>;
  const van = data.vans.find((v) => v.id === open) || data.vans.find((v) => v.trip?.status === "running") || data.vans[0];
  const t = van.trip;
  return (
    <div data-testid="transport-live">
      <div className="erp-tabs small" role="tablist">{data.vans.map((v) => <button key={v.id} role="tab" className={v.id === van.id ? "on" : ""} onClick={() => setOpen(v.id)} data-testid={`live-van-${v.name}`}>{v.name}{v.trip?.status === "running" ? " ●" : ""}</button>)}</div>
      <div className="erp-grid two">
        <Card title={van.name} icon={Bus} testid="live-van-card" action={t && <span className={`erp-badge ${STATUS[t.status][1]}`} data-testid="live-trip-status">{STATUS[t.status][0]}</span>}>
          <p style={{ margin: "0 0 12px", fontSize: 14 }}>{van.vehicle_no || "Vehicle no. not saved"} · Driver: <b>{van.driver_name || "not assigned"}</b>{van.driver_mobile && <> · <a className="erp-link" href={`tel:${van.driver_mobile}`}><Phone size={13} style={{ display: "inline" }} /> {van.driver_mobile}</a></>}</p>
          {!t ? <Empty>No trip today yet for this van.</Empty> : <><p className="erp-note" style={{ marginTop: 0 }}>{TRIP[t.kind]} · {shortDate(t.date)} · {t.boarded} of {t.total} students boarded</p><TripFacts trip={t} />
            {t.status === "running" || t.last ? <VanMap last={t.last} track={t.track} school={t.school} stops={t.stops} stale={t.stale} /> : <p className="erp-note">The map appears when the driver taps Start Trip.</p>}</>}
        </Card>
        <Card className="flush" title={t ? `Students (${t.boarded} of ${t.total} boarded)` : `Students (${van.riders})`} icon={Users} testid="live-students-card">
          {t ? <div className="erp-table-wrap" style={{ maxHeight: 520, overflowY: "auto" }}><table className="erp-table" data-testid="live-students-table"><thead><tr><th>Student</th><th>Stop</th><th>Boarded</th><th>{t.kind === "pickup" ? "At School" : "Dropped"}</th></tr></thead>
            <tbody>{t.riders.map((r) => <tr key={r.id} data-testid={`live-student-${r.admission_no}`}><td><b>{r.name}</b><small style={{ display: "block" }}>{r.class_name} - {r.section}</small></td><td>{r.stop || "—"}</td>
              <td>{r.boarded_at ? vanClock(r.boarded_at) : <span className="erp-badge inactive">Not boarded</span>}</td><td>{t.kind === "pickup" ? (r.boarded_at && t.reached_school_at ? vanClock(t.reached_school_at) : "—") : r.dropped_at ? vanClock(r.dropped_at) : "—"}</td></tr>)}</tbody></table></div>
            : <Empty>The boarded students appear here when the driver opens a trip.</Empty>}
        </Card>
      </div>
    </div>
  );
}

// ---------- Vans, drivers, stops and students (administrator) ----------
const NEW_VAN = { name: "", vehicle_no: "", driver_user_id: "", driver_mobile: "", stops: [], riders: [] };
function VanForm({ van, drivers, onDone, onClose }) {
  const api = useApi();
  const [form, setForm] = useState({ ...van, riders: van.riders.map((r) => ({ ...r })) });
  const [stop, setStop] = useState("");
  const [q, setQ] = useState("");
  const [found, setFound] = useState(null);
  const addStop = () => { if (stop.trim().length < 2) return; setForm({ ...form, stops: [...form.stops, { id: `new-${Date.now()}`, name: stop.trim() }] }); setStop(""); };
  const find = async (e) => { e.preventDefault(); if (q.trim().length < 2) return; try { setFound((await api("get", `/students?q=${encodeURIComponent(q.trim())}`)).students.slice(0, 30)); } catch (err) { toast.error(errorText(err)); } };
  const save = async () => {
    const body = { name: form.name, vehicle_no: form.vehicle_no, driver_user_id: form.driver_user_id, driver_mobile: form.driver_mobile, stops: form.stops.map((s) => ({ id: s.id, name: s.name })), riders: form.riders.map((r) => ({ student_id: r.student_id, stop_id: r.stop_id || "" })) };
    try { await (van.id ? api("put", `/transport/vans/${van.id}`, body) : api("post", "/transport/vans", body)); toast.success("Van saved"); onDone(); } catch (err) { toast.error(errorText(err)); }
  };
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), "data-testid": `van-${k.replace(/_/g, "-")}-input` });
  const on = new Set(form.riders.map((r) => r.student_id));
  return (
    <div className="erp-modal" data-testid="van-dialog"><div className="erp-modal-box wide">
      <header><h2>{van.id ? "Edit Van" : "Add Van"}</h2><button type="button" className="erp-btn ghost" onClick={onClose} data-testid="van-close-button">Close</button></header>
      <div className="erp-fields" style={{ marginTop: 14 }}>
        <Field label="Van Name / Route" required><input required {...bind("name")} placeholder="e.g. Van 1 - Hinganghat Road" /></Field>
        <Field label="Vehicle No."><input {...bind("vehicle_no")} placeholder="MH 32 AB 1234" /></Field>
        <Field label="Driver (login with role Van Driver)"><select {...bind("driver_user_id")}><option value="">Not assigned</option>{drivers.map((d) => <option key={d.user_id} value={d.user_id}>{d.name}{d.phone ? ` · ${d.phone}` : ""}</option>)}</select></Field>
        <Field label="Driver Mobile (shown to parents and teachers)"><input {...bind("driver_mobile")} placeholder="Taken from the driver's login when left blank" /></Field>
      </div>
      {!drivers.length && <p className="erp-note">No driver login yet. Create one in More Modules → User Control with the role "Van Driver", then choose it here.</p>}
      <h3>Stops (in the order the van reaches them)</h3>
      <div className="erp-inline"><input value={stop} onChange={(e) => setStop(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addStop(); } }} placeholder="Stop name, e.g. Kangaon Chowk" data-testid="van-stop-input" /><button type="button" className="erp-btn ghost" onClick={addStop} data-testid="van-stop-add"><Plus size={15} /> Add Stop</button></div>
      <div className="erp-chips" data-testid="van-stops">{form.stops.map((s) => <span key={s.id}>{s.name}<button type="button" aria-label={`Remove ${s.name}`} onClick={() => setForm({ ...form, stops: form.stops.filter((x) => x.id !== s.id), riders: form.riders.map((r) => (r.stop_id === s.id ? { ...r, stop_id: "" } : r)) })}><X size={13} /></button></span>)}</div>
      <h3>Students on this van ({form.riders.length})</h3>
      <form className="erp-inline" onSubmit={find}><div className="erp-search" style={{ flex: 1 }}><Search size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a student by name, roll or admission no…" data-testid="van-student-search" /></div><button className="erp-btn ghost" data-testid="van-student-search-button">Search</button></form>
      {found && <ul className="ap-rows" data-testid="van-student-results">{found.length ? found.map((s) => <li key={s.id}><span><b>{s.name}</b><small>{s.class_name} - {s.section} · {s.admission_no}</small></span>
        {on.has(s.id) ? <em className="erp-badge active">Added</em> : <button type="button" className="erp-btn sm" onClick={() => setForm({ ...form, riders: [...form.riders, { student_id: s.id, stop_id: "", name: s.name, class_name: s.class_name, section: s.section, admission_no: s.admission_no }] })} data-testid={`van-student-add-${s.admission_no}`}>Add</button>}</li>) : <li><span>No students found.</span></li>}</ul>}
      {form.riders.length > 0 && <div className="erp-table-wrap"><table className="erp-table" data-testid="van-riders-table"><thead><tr><th>Student</th><th>Stop</th><th /></tr></thead>
        <tbody>{form.riders.map((r) => <tr key={r.student_id}><td><b>{r.name}</b><small style={{ display: "block" }}>{r.class_name} - {r.section}</small></td>
          <td><select value={r.stop_id || ""} onChange={(e) => setForm({ ...form, riders: form.riders.map((x) => (x.student_id === r.student_id ? { ...x, stop_id: e.target.value } : x)) })} data-testid={`van-rider-stop-${r.admission_no}`}><option value="">No stop chosen</option>{form.stops.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></td>
          <td><button type="button" className="erp-icon danger" aria-label="Remove student" onClick={() => setForm({ ...form, riders: form.riders.filter((x) => x.student_id !== r.student_id) })} data-testid={`van-rider-remove-${r.admission_no}`}><Trash2 size={15} /></button></td></tr>)}</tbody></table></div>}
      <div className="erp-formactions"><button type="button" className="erp-btn" onClick={save} disabled={form.name.trim().length < 2} data-testid="van-save-button"><Save size={16} /> Save Van</button></div>
    </div></div>
  );
}

function Vans() {
  const api = useApi();
  const vans = useLoad("/transport/vans");
  const drivers = useLoad("/transport/drivers");
  const [edit, setEdit] = useState(null);
  if (!vans.data || !drivers.data) return <Loading error={vans.error || drivers.error} />;
  const remove = async (v) => {
    if (!window.confirm(`Remove ${v.name}? Its ${v.riders.length} students will no longer be on any van.`)) return;
    try { await api("delete", `/transport/vans/${v.id}`); vans.reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div data-testid="transport-vans">
      <div className="erp-filters"><span style={{ flex: 1 }} /><button className="erp-btn" onClick={() => setEdit(NEW_VAN)} data-testid="van-add-button"><Plus size={16} /> Add Van</button></div>
      {vans.data.vans.length ? <div className="erp-grid two">{vans.data.vans.map((v) => <Card key={v.id} title={v.name} icon={Bus} testid={`van-card-${v.name}`}
        action={<div className="erp-inline" style={{ margin: 0 }}><button className="erp-icon" onClick={() => setEdit(v)} aria-label="Edit van" data-testid={`van-edit-${v.name}`}><Pencil size={15} /></button><button className="erp-icon danger" onClick={() => remove(v)} aria-label="Remove van" data-testid={`van-delete-${v.name}`}><Trash2 size={15} /></button></div>}>
        <p style={{ margin: 0, fontSize: 14 }}>{v.vehicle_no || "Vehicle no. not saved"} · Driver: <b>{v.driver_name || "not assigned"}</b>{v.driver_mobile ? ` · ${v.driver_mobile}` : ""}</p>
        <p className="erp-note"><MapPin size={14} /> {v.stops.length ? v.stops.map((s) => s.name).join(" → ") : "No stops added"}</p>
        <p className="erp-note"><Users size={14} /> {v.riders.length} students{v.riders.length ? `: ${v.riders.slice(0, 6).map((r) => r.name).join(", ")}${v.riders.length > 6 ? "…" : ""}` : ""}</p>
      </Card>)}</div> : <Empty>No vans yet. Add a van, choose its driver, add the stops and put the students on it.</Empty>}
      {edit && <VanForm van={edit} drivers={drivers.data.drivers} onClose={() => setEdit(null)} onDone={() => { setEdit(null); vans.reload(); }} />}
    </div>
  );
}

function History() {
  const [date, setDate] = useState(todayIso());
  const { data, error } = useLoad(`/transport/trips?date=${date}`);
  return (
    <div data-testid="transport-history">
      <div className="erp-filters"><input type="date" value={date} max={todayIso()} onChange={(e) => e.target.value && setDate(e.target.value)} data-testid="history-date-input" /></div>
      {!data ? <Loading error={error} /> : <Card className="flush" title={`Trips on ${shortDate(date)}`} testid="history-card">
        {data.trips.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="history-table"><thead><tr><th>Van</th><th>Driver</th><th>Journey</th><th>Departure</th><th>Reached School</th><th>Ended</th><th>Boarded</th><th>Delays</th></tr></thead>
          <tbody>{data.trips.map((t) => <tr key={t.id}><td><b>{t.van_name}</b><small style={{ display: "block" }}>{t.vehicle_no}</small></td><td>{t.driver_name || "—"}</td><td>{TRIP[t.kind]}</td><td>{vanClock(t.started_at)}</td><td>{vanClock(t.reached_school_at)}</td>
            <td>{t.status === "ended" ? vanClock(t.ended_at) : <span className={`erp-badge ${STATUS[t.status][1]}`}>{STATUS[t.status][0]}</span>}</td><td>{t.boarded} / {t.total}</td><td>{t.delays.length ? t.delays.map((d) => `${d.minutes} min: ${d.reason}`).join("; ") : "—"}</td></tr>)}</tbody></table></div>
          : <Empty>No van trips on this day.</Empty>}
      </Card>}
    </div>
  );
}

export default function Transport() {
  const { can } = useOutletContext();
  const [tab, setTab] = useState("live");
  const tabs = [["live", "Live Tracking"], can("transport:manage") && ["vans", "Vans & Students"], ["history", "Trip History"]].filter(Boolean);
  return (
    <div data-testid="erp-transport">
      <PageHead icon={Bus} title="Van Tracking" text="School vans, boarded students, live location and arrival times" />
      <div className="erp-tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => setTab(k)} data-testid={`transport-tab-${k}`}>{label}</button>)}</div>
      {tab === "live" && <Live />}
      {tab === "vans" && <Vans />}
      {tab === "history" && <History />}
    </div>
  );
}

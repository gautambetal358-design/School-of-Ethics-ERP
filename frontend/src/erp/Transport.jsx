import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Activity, AlertTriangle, Bus, CheckCircle2, Clock3, MapPin, Navigation, Pencil, Phone, Plus, Route, Save, Search, Trash2, UserRound, Users, X } from "lucide-react";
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

function riderState(rider, trip) {
  if (rider.dropped_at) return ["Dropped", "inactive"];
  if (rider.boarded_at && trip.kind === "pickup" && trip.reached_school_at) return ["At school", "active"];
  if (rider.boarded_at) return ["On board", "active"];
  return ["Waiting", "on-hold"];
}

function onboardCount(trip) {
  if (!trip || trip.status !== "running") return 0;
  return trip.riders.filter(
    (rider) =>
      rider.boarded_at &&
      (trip.kind === "pickup" ? !trip.reached_school_at : !rider.dropped_at)
  ).length;
}

function OperationsOverview() {
  const { data, error, reload } = useLoad("/transport/live");
  const [selectedId, setSelectedId] = useState("");
  usePolling(reload);

  if (!data) return <Loading error={error} />;

  const vans = data.vans || [];
  const active = vans.filter(
    (van) => van.trip && ["boarding", "running"].includes(van.trip.status)
  );
  const running = active.filter((van) => van.trip.status === "running");
  const assignedStudents = vans.reduce((sum, van) => sum + (van.riders || 0), 0);
  const studentsOnboard = active.reduce(
    (sum, van) => sum + onboardCount(van.trip),
    0
  );
  const freshGps = running.filter((van) => !van.trip.stale).length;
  const gpsPercent = running.length
    ? Math.round((freshGps / running.length) * 100)
    : null;

  const selected =
    vans.find((van) => van.id === selectedId) || active[0] || vans[0] || null;
  const trip = selected?.trip;
  const riders = trip && ["boarding", "running"].includes(trip.status) ? trip.riders || [] : [];

  const alerts = [];
  vans.forEach((van) => {
    const currentTrip = van.trip;
    if (!currentTrip) return;
    if (currentTrip.stale) {
      alerts.push({
        key: van.id + "-stale",
        kind: "warning",
        title: van.name + " GPS update is delayed",
        text: "Driver phone has not sent a recent location.",
        time: currentTrip.last?.at ? vanClock(currentTrip.last.at) : "No GPS update",
      });
    }
    const latestDelay = currentTrip.delays?.[currentTrip.delays.length - 1];
    if (latestDelay) {
      alerts.push({
        key: van.id + "-delay",
        kind: "warning",
        title: van.name + " delay reported",
        text: latestDelay.minutes + " min late" + (latestDelay.reason ? " · " + latestDelay.reason : ""),
        time: latestDelay.at ? vanClock(latestDelay.at) : "",
      });
    }
    if (currentTrip.reached_school_at) {
      alerts.push({
        key: van.id + "-arrival",
        kind: "success",
        title: van.name + " reached school",
        text: "Arrival recorded from the driver's trip.",
        time: vanClock(currentTrip.reached_school_at),
      });
    }
  });

  return (
    <div className="to-dashboard" data-testid="transport-operations-dashboard">
      <section className="to-hero">
        <div className="to-hero-icon"><Bus size={30} /></div>
        <div>
          <h2>Transport Operations</h2>
          <p>Live fleet, trips and student boarding information</p>
        </div>
        <span className="to-live-pill"><i /> Updating every 10 seconds</span>
      </section>

      <section className="to-kpis" aria-label="Fleet summary">
        <div className="to-kpi blue"><Bus /><span>Total Vehicles</span><b>{vans.length}</b></div>
        <div className="to-kpi green"><Users /><span>Students On Board</span><b>{studentsOnboard} <small>/ {assignedStudents}</small></b></div>
        <div className="to-kpi purple"><Navigation /><span>Active Trips</span><b>{active.length}</b></div>
        <div className="to-kpi amber"><Activity /><span>GPS Fresh</span><b>{gpsPercent == null ? "—" : gpsPercent + "%"}</b></div>
        <div className="to-kpi pink"><AlertTriangle /><span>Alerts</span><b>{alerts.filter((item) => item.kind === "warning").length}</b></div>
      </section>

      <div className="to-top-grid">
        <section className="to-panel">
          <header className="to-panel-head map-head">
            <span><MapPin size={19} /> Live GPS Tracking</span>
            {trip?.last && <small><i /> Updated {vanClock(trip.last.at)}</small>}
          </header>
          {trip && (trip.last || trip.track?.length > 1) ? (
            <div className="to-map-wrap">
              <VanMap
                last={trip.last}
                track={trip.track}
                school={trip.school}
                stops={trip.stops}
                stale={trip.stale}
              />
            </div>
          ) : (
            <div className="to-map-empty">
              <MapPin size={28} />
              <b>{selected ? selected.name : "No vehicles added"}</b>
              <span>
                {trip?.status === "boarding"
                  ? "GPS tracking starts when the driver starts the trip."
                  : "A driver's active trip will appear here when GPS starts."}
              </span>
            </div>
          )}
          {active.length > 0 && (
            <div className="to-vehicle-picks">
              {active.map((van) => (
                <button
                  type="button"
                  key={van.id}
                  className={selected?.id === van.id ? "selected" : ""}
                  onClick={() => setSelectedId(van.id)}
                  data-testid={"operations-map-van-" + van.id}
                >
                  <Bus size={14} /> {van.name}
                </button>
              ))}
            </div>
          )}
        </section>

        <div className="to-right-stack">
          <section className="to-panel">
            <header className="to-panel-head trips-head">
              <span><Bus size={18} /> Active Trips</span>
              <b>{active.length}</b>
            </header>
            {active.length ? (
              <div className="to-trip-list">
                {active.map((van) => {
                  const currentTrip = van.trip;
                  const status = STATUS[currentTrip.status] || ["Unknown", "inactive"];
                  const location = currentTrip.last
                    ? currentTrip.last.lat.toFixed(4) + ", " + currentTrip.last.lng.toFixed(4)
                    : "GPS not reporting";
                  return (
                    <button
                      type="button"
                      className={"to-trip-row" + (selected?.id === van.id ? " selected" : "")}
                      key={van.id}
                      onClick={() => setSelectedId(van.id)}
                    >
                      <span className="to-trip-main">
                        <b>{van.vehicle_no || van.name}</b>
                        <small>{van.name} · {currentTrip.driver_name || van.driver_name || "Driver not assigned"}</small>
                      </span>
                      <span className="to-trip-location">{location}</span>
                      <span className={"erp-badge " + status[1]}>{status[0]}</span>
                      <small className="to-trip-eta">
                        {currentTrip.eta_min != null
                          ? currentTrip.eta_min + " min to " + (currentTrip.eta_to || "destination")
                          : "ETA —"}
                      </small>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="to-panel-empty">No active trips have been started.</div>
            )}
          </section>

          <section className="to-panel">
            <header className="to-panel-head alerts-head">
              <span><AlertTriangle size={18} /> Transport Alerts</span>
              <b>{alerts.length}</b>
            </header>
            {alerts.length ? (
              <ul className="to-alert-list">
                {alerts.slice(0, 5).map((item) => (
                  <li key={item.key} className={item.kind}>
                    {item.kind === "success" ? <CheckCircle2 size={17} /> : <AlertTriangle size={17} />}
                    <span><b>{item.title}</b><small>{item.text}</small></span>
                    <time>{item.time}</time>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="to-panel-empty">No delays or GPS alerts reported today.</div>
            )}
          </section>
        </div>
      </div>

      <div className="to-bottom-grid">
        <section className="to-panel">
          <header className="to-panel-head students-head">
            <span><Users size={18} /> Student List</span>
            <b>{riders.length}</b>
          </header>
          {riders.length ? (
            <div className="to-table-wrap">
              <table className="to-table">
                <thead><tr><th>Roll No.</th><th>Student</th><th>Class</th><th>Stop</th><th>Status</th></tr></thead>
                <tbody>
                  {riders.map((rider) => {
                    const status = riderState(rider, trip);
                    return (
                      <tr key={rider.id}>
                        <td>{rider.roll_no || "—"}</td>
                        <td><b>{rider.name}</b></td>
                        <td>{rider.class_name} - {rider.section}</td>
                        <td>{rider.stop || "—"}</td>
                        <td><span className={"erp-badge " + status[1]}>{status[0]}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="to-panel-empty">
              {selected ? "Student boarding details appear when a trip is opened." : "Add a vehicle and students to begin."}
            </div>
          )}
        </section>

        <section className="to-panel">
          <header className="to-panel-head driver-head">
            <span><UserRound size={18} /> Driver Details</span>
          </header>
          {selected ? (
            <div className="to-driver-card">
              <div className="to-driver-avatar">
                {(selected.driver_name || "D").split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}
              </div>
              <div className="to-driver-data">
                <b>{trip?.driver_name || selected.driver_name || "Driver not assigned"}</b>
                <span>{selected.vehicle_no || selected.name}</span>
                {selected.driver_mobile
                  ? <a href={"tel:" + selected.driver_mobile}><Phone size={14} /> {selected.driver_mobile}</a>
                  : <small>No driver mobile saved</small>}
                <span className={"erp-badge " + (trip?.status === "running" ? "active" : trip?.status === "boarding" ? "on-hold" : "inactive")}>
                  {trip?.status === "running" ? "On duty" : trip?.status === "boarding" ? "Boarding" : "No active trip"}
                </span>
              </div>
            </div>
          ) : (
            <div className="to-panel-empty">Driver details will appear after a van is added.</div>
          )}
          <p className="to-footnote">Driver photo and licence details are not stored in the current transport records.</p>
        </section>

        <section className="to-panel">
          <header className="to-panel-head route-head">
            <span><Route size={18} /> Route & Driver Status</span>
          </header>
          {vans.length ? (
            <div className="to-route-list">
              {vans.map((van) => {
                const currentTrip = van.trip;
                const totalStops = currentTrip?.stops?.length || 0;
                const reached = Object.keys(currentTrip?.stops_reached || {}).length;
                const progress = totalStops ? Math.min(100, Math.round((reached / totalStops) * 100)) : 0;
                const state = currentTrip
                  ? (STATUS[currentTrip.status] || ["Unknown", "inactive"])
                  : ["No trip", "inactive"];
                return (
                  <div className="to-route-row" key={van.id}>
                    <div className="to-route-top">
                      <span><b>{van.name}</b><small>{van.driver_name || "Driver unassigned"}</small></span>
                      <span className={"erp-badge " + state[1]}>{state[0]}</span>
                    </div>
                    <div className="to-progress"><i style={{ width: progress + "%" }} /></div>
                    <small>{reached} of {totalStops} stops recorded</small>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="to-panel-empty">No routes are configured yet.</div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function Transport() {
  const { can } = useOutletContext();
  const [tab, setTab] = useState("operations");
  const tabs = [
    ["operations", "Transport Operations"],
    ["live", "Live Tracking"],
    can("transport:manage") && ["vans", "Vans & Students"],
    ["history", "Trip History"],
  ].filter(Boolean);
  return (
    <div className="erp-transport" data-testid="erp-transport">
      <PageHead icon={Bus} title="Transport Operations" text="Fleet, student boarding, live trip status and route progress" />
      <div className="erp-tabs" role="tablist">
        {tabs.map(([key, label]) => (
          <button
            key={key}
            role="tab"
            className={tab === key ? "on" : ""}
            onClick={() => setTab(key)}
            data-testid={"transport-tab-" + key}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "operations" && <OperationsOverview />}
      {tab === "live" && <Live />}
      {tab === "vans" && <Vans />}
      {tab === "history" && <History />}
    </div>
  );
}
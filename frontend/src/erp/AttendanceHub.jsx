import { useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import { Area, AreaChart, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, CalendarCheck, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, ClipboardList, Clock, Download, Pencil, Eye, History, Plane, RefreshCw, ScanFace, UserCheck, Users, XCircle } from "lucide-react";
import { toast } from "sonner";
import Attendance from "@/erp/Attendance";
import { CampusCard, clock as scanTime, StaffAttendance } from "@/erp/StaffAttendance";
import { BlobImg } from "@/erp/AppCommon";
import { errorText, shortDate, timeAgo, todayIso, useApi, useLoad } from "@/erp/api";
import { Card, ClassOptions, Empty, Kpi, Loading, PageHead, Photo } from "@/erp/ui";

const TONE = { Present: "#16a34a", Absent: "#e11d48", Late: "#f59e0b", "On Leave": "#2563eb", "Not marked": "#94a3b8" };
const clock = (iso) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
const monthName = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
const shiftMonth = (m, by) => { const d = new Date(`${m}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + by); return d.toISOString().slice(0, 7); };
const share = (n, total) => (total ? `${n} (${Math.round((n * 1000) / total) / 10}%)` : `${n}`);

function Donut({ title, parts, percent }) {
  const data = parts.filter((p) => p.value > 0);
  const total = parts.reduce((t, p) => t + p.value, 0);
  return (
    <div className="erp-att-donut" data-testid={`donut-${title.toLowerCase().replace(/ /g, "-")}`}>
      <b>{title}</b>
      <div className="ring"><ResponsiveContainer width="100%" height={170}><PieChart><Pie data={data.length ? data : [{ name: "No data", value: 1 }]} dataKey="value" innerRadius={56} outerRadius={78} stroke="none">
        {(data.length ? data : [{ name: "Not marked" }]).map((p) => <Cell key={p.name} fill={TONE[p.name]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer><span>{percent == null ? "—" : `${percent}%`}<small>Attendance</small></span></div>
      <ul>{parts.map((p) => <li key={p.name}><i style={{ background: TONE[p.name] }} />{p.name}<b>{share(p.value, total)}</b></li>)}</ul>
    </div>
  );
}

function Calendar({ month, days, selected, onPick, onMonth }) {
  const blanks = days.length ? (days[0].weekday + 1) % 7 : 0;  // weekday: Monday = 0; the grid starts on Sunday
  const tone = (d) => (!d.marked ? "" : d.Absent > 0 && d.Absent >= d.Present + d.Late ? "bad" : d.Late > 0 || d.Absent > 0 ? "warn" : "good");
  return (
    <Card title="Staff Attendance Calendar" icon={CalendarDays} testid="staff-calendar-card">
      <div className="erp-cal-nav"><button onClick={() => onMonth(shiftMonth(month, -1))} aria-label="Previous month" data-testid="calendar-prev"><ChevronLeft size={18} /></button><b data-testid="calendar-month">{monthName(month)}</b>
        <button onClick={() => onMonth(shiftMonth(month, 1))} disabled={month >= todayIso().slice(0, 7)} aria-label="Next month" data-testid="calendar-next"><ChevronRight size={18} /></button></div>
      <div className="erp-cal">{["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <span key={d} className="head">{d}</span>)}
        {Array.from({ length: blanks }).map((_, i) => <span key={`b${i}`} />)}
        {days.map((d) => <button key={d.date} className={`${tone(d)} ${d.date === selected ? "on" : ""}`} disabled={d.date > todayIso()} onClick={() => onPick(d.date)}
          title={d.marked ? `${d.Present} present, ${d.Late} late, ${d.Absent} absent, ${d["On Leave"]} on leave` : "No attendance marked"} data-testid={`calendar-day-${d.date}`}>{Number(d.date.slice(8))}</button>)}</div>
      <div className="erp-legend"><span><i style={{ background: TONE.Present }} />All present</span><span><i style={{ background: TONE.Late }} />Some late / absent</span><span><i style={{ background: TONE.Absent }} />Mostly absent</span></div>
    </Card>
  );
}

function StudentsTab({ day }) {
  const { data, error } = useLoad(`/attendance/overview?day=${day}`);
  if (!data) return <Loading error={error} />;
  return (
    <>
      <div className="erp-kpis four">
        <Kpi icon={Users} label="Total Students" value={data.total} testid="att-kpi-students" />
        <Kpi icon={CheckCircle2} label="Student Attendance" value={data.percent == null ? "—" : `${data.percent}%`} tone="teal" testid="att-kpi-percent" />
        <Kpi icon={UserCheck} label="Present" value={data.present} tone="blue" testid="att-kpi-present" />
        <Kpi icon={XCircle} label="Absent" value={data.absent} hint={data.not_marked ? `${data.not_marked} not marked` : ""} tone="orange" testid="att-kpi-absent" />
      </div>
      <div className="erp-grid att">
        <Card className="flush" title={`Daily Attendance – Students · ${shortDate(data.date)}`} icon={Users} testid="att-class-card">
          {data.classes.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="att-class-table"><thead><tr><th>Class</th><th>Total Students</th><th>Present</th><th>Absent</th><th>Not Marked</th><th>Attendance %</th></tr></thead>
            <tbody>{data.classes.map((c) => <tr key={c.class_name} data-testid={`att-class-${c.class_name}`}><td><b>{c.class_name}</b></td><td>{c.total}</td><td>{c.present}</td><td>{c.absent}</td><td>{c.not_marked}</td>
              <td>{c.percent == null ? "—" : <span className={`erp-badge ${c.percent >= 75 ? "active" : "overdue"}`}>{c.percent}%</span>}</td></tr>)}</tbody></table></div> : <Empty>No active students in this academic year.</Empty>}
        </Card>
        <div>
          <Card title="Attendance Analytics" icon={BarChart3} testid="att-analytics-card"><Donut title="Student Attendance" percent={data.percent} parts={[{ name: "Present", value: data.present }, { name: "Absent", value: data.absent }, { name: "Not marked", value: data.not_marked }]} /></Card>
          <Card title="Recent Activity" icon={History} testid="att-activity-card">{data.activities.length ? <ul className="erp-feed">{data.activities.map((a) => <li key={a.id}><CheckCircle2 size={16} /><span>{a.text}</span><small>{timeAgo(a.created_at)}</small></li>)}</ul> : <Empty>No attendance marked yet.</Empty>}</Card>
        </div>
      </div>
    </>
  );
}

function StaffTab({ day, setDay }) {
  const [month, setMonth] = useState(day.slice(0, 7));
  const [viewing, setViewing] = useState(null);
  const { data, error } = useLoad(`/staff-attendance/overview?day=${day}&month=${month}`);
  if (!data) return <Loading error={error} />;
  const c = data.counts;
  const of = (n) => (data.total ? `${Math.round((n * 1000) / data.total) / 10}%` : "");
  return (
    <>
      <div className="erp-kpis five">
        <Kpi icon={Users} label="Total Staff" value={data.total} testid="staff-kpi-total" />
        <Kpi icon={CheckCircle2} label="Present" value={c.Present} hint={of(c.Present)} tone="teal" testid="staff-kpi-present" />
        <Kpi icon={XCircle} label="Absent" value={c.Absent} hint={of(c.Absent)} tone="red" testid="staff-kpi-absent" />
        <Kpi icon={Clock} label="Late" value={c.Late} hint={`after ${data.late_after}`} tone="orange" testid="staff-kpi-late" />
        <Kpi icon={Plane} label="On Leave" value={c["On Leave"]} hint={of(c["On Leave"])} tone="blue" testid="staff-kpi-leave" />
      </div>
      <div className="erp-grid att">
        <Card className="flush" title={`Daily Attendance – ${shortDate(data.date)}`} icon={CalendarCheck} testid="staff-daily-card">
          {data.daily.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="staff-daily-table"><thead><tr><th>#</th><th>Teacher / Staff Name</th><th>Designation</th><th>Status</th><th>Check In</th><th>Check Out</th><th>Action</th></tr></thead>
            <tbody>{data.daily.map((p, i) => <tr key={p.user_id} data-testid={`staff-daily-${p.user_id}`}><td>{i + 1}</td><td><b>{p.name}</b></td><td>{p.designation}</td>
              <td><span className="erp-status" style={{ color: TONE[p.status], background: `${TONE[p.status]}1a` }}>{p.status}</span></td>
              <td>{p.record ? clock(p.record.in.time) : "—"}</td><td>{p.record?.out ? clock(p.record.out.time) : "—"}</td>
              <td>{p.record ? <button className="erp-link" onClick={() => setViewing(p)} data-testid={`staff-daily-view-${p.user_id}`}><Eye size={14} /> View</button> : "—"}</td></tr>)}</tbody></table></div>
            : <Empty>No office staff or teacher accounts yet. Give people a role on the Users page.</Empty>}
        </Card>
        <Calendar month={data.month} days={data.days} selected={data.date} onPick={setDay} onMonth={setMonth} />
      </div>
      <div className="erp-grid three">
        <Card title="Staff Attendance Analytics" icon={BarChart3} testid="staff-analytics-card"><Donut title="Overall Attendance" percent={data.percent} parts={["Present", "Absent", "Late", "On Leave"].map((k) => ({ name: k, value: c[k] }))} /></Card>
        <Card title="Attendance Trend" icon={BarChart3} testid="staff-trend-card">
          {data.trend.length ? <ResponsiveContainer width="100%" height={220}><AreaChart data={data.trend.map((t) => ({ ...t, label: monthName(t.month).slice(0, 3) }))} margin={{ left: -18, right: 8, top: 10 }}>
            <XAxis dataKey="label" tickLine={false} axisLine={false} /><YAxis domain={[0, 100]} tickFormatter={(v) => `${v}%`} tickLine={false} axisLine={false} /><Tooltip formatter={(v) => `${v}%`} />
            <Area type="monotone" dataKey="percent" stroke="#1583d8" fill="#1583d822" strokeWidth={2.5} dot /></AreaChart></ResponsiveContainer> : <Empty>The trend appears once staff start marking attendance.</Empty>}
        </Card>
        <Card title="Recent Activity" icon={History} testid="staff-activity-card">
          {data.recent.length ? <ul className="erp-feed">{data.recent.map((r) => <li key={r.id + (r.out ? "o" : "i")}><CheckCircle2 size={16} /><span>{r.name} {r.out ? "checked out" : "checked in"}<small style={{ display: "block" }}>{shortDate(r.date)}</small></span><small>{clock((r.out || r.in).time)}</small></li>)}</ul> : <Empty>No check-ins yet.</Empty>}
        </Card>
      </div>
      {viewing && <div className="erp-modal" onClick={() => setViewing(null)} data-testid="staff-daily-dialog"><form onSubmit={(e) => e.preventDefault()} onClick={(e) => e.stopPropagation()}>
        <header><h2>{viewing.name}</h2><button type="button" className="erp-btn ghost" onClick={() => setViewing(null)}>Close</button></header>
        <dl className="erp-dl">{[["in", "Check In"], ["out", "Check Out"]].map(([k, label]) => { const s = viewing.record[k]; return <div key={k}><dt>{label}</dt><dd>{s ? <>{clock(s.time)} · <a className="erp-link" href={`https://www.google.com/maps?q=${s.lat},${s.lng}`} target="_blank" rel="noreferrer">{s.lat.toFixed(5)}, {s.lng.toFixed(5)}</a>{s.distance_m != null && ` · ${s.distance_m} m from school`}</> : "—"}</dd></div>; })}</dl>
        <p className="erp-note">Selfies are in the “Records & Settings” tab.</p>
      </form></div>}
    </>
  );
}

// Student Records & Settings: date-wise check-in / check-out, school location and the registered student faces (same layout as the staff tab).
const WA = { not_connected: "WhatsApp not connected", failed: "WhatsApp failed", accepted: "WhatsApp sent", sent: "WhatsApp sent", delivered: "WhatsApp delivered", read: "WhatsApp read" };
function ScanCell({ stamp, wa }) {
  return <td>{stamp ? <><b>{scanTime(stamp.time)}</b><small style={{ display: "block", color: "var(--muted)" }}>by {stamp.by_name || "teacher"}</small>{wa && <small style={{ display: "block", color: wa === "failed" ? "#c2410c" : "var(--muted)" }} data-testid="scan-whatsapp-status">{WA[wa]}</small>}</> : "—"}</td>;
}

function StudentFaces({ pick, canReset }) {
  const api = useApi();
  const { data, error, reload } = useLoad(`/app/student-faces?${new URLSearchParams({ class_name: pick.class_name, section: pick.class_name ? pick.section : "" })}`);
  const reset = async (s) => {
    if (!window.confirm(`Reset the registered face of ${s.name}? A teacher will have to register it again before face attendance.`)) return;
    try { await api("delete", `/app/student-faces/${s.id}`); toast.success("Face reset"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <Card title="Registered Faces" icon={ScanFace} className="flush" testid="student-faces-card">
      {!data ? <Loading error={error} /> : <>
        <p className="erp-note" style={{ margin: "0 20px 12px" }}>{pick.class_name ? `${data.registered} of ${data.total} students of this class have a registered face.` : `${data.registered} students have a registered face. Choose a class above to also see who is not registered.`} Teachers register faces in the phone app.</p>
        {data.students.length ? <div className="erp-table-wrap" style={{ maxHeight: 420, overflowY: "auto" }}><table className="erp-table" data-testid="student-faces-table"><thead><tr><th>Student</th><th>Face</th><th /></tr></thead>
          <tbody>{data.students.map((s) => <tr key={s.id} data-testid={`student-face-row-${s.admission_no}`}><td><b>{s.name}</b><small style={{ display: "block" }}>{s.class_name} - {s.section} · Roll {s.roll_no || "—"}</small></td>
            <td>{s.face_registered_at ? <span className="erp-stampcell"><BlobImg path={`/app/student-faces/${s.id}/photo`} name={s.name} className="sm" /> since {shortDate(s.face_registered_at)}</span> : <span className="erp-badge inactive">Not registered</span>}</td>
            <td>{s.face_registered_at && canReset && <button className="erp-btn ghost sm" onClick={() => reset(s)} data-testid={`student-face-reset-${s.admission_no}`}>Reset</button>}</td></tr>)}</tbody></table></div>
          : <Empty>No student face is registered yet.</Empty>}
      </>}
    </Card>
  );
}

function StudentRecords() {
  const { meta, can } = useOutletContext();
  const [pick, setPick] = useState({ date_from: todayIso(), date_to: todayIso(), class_name: "", section: "", status: "" });
  const { data, error, reload } = useLoad(`/attendance/records?${new URLSearchParams(pick)}`);
  const set = (k) => (e) => setPick({ ...pick, [k]: e.target.value, ...(k === "date_from" && e.target.value > pick.date_to ? { date_to: e.target.value } : {}) });
  return (
    <div data-testid="student-attendance-records">
      <PageHead icon={ClipboardList} title="Student Attendance" text="Check-in and check-out of students by face scan, with the exact time"><button className="erp-btn ghost" onClick={reload} data-testid="student-records-refresh"><RefreshCw size={15} /> Refresh</button></PageHead>
      <div className="erp-filters">
        <input type="date" value={pick.date_from} max={todayIso()} onChange={set("date_from")} data-testid="student-records-from" />
        <input type="date" value={pick.date_to} min={pick.date_from} max={todayIso()} onChange={set("date_to")} data-testid="student-records-to" />
        <select value={pick.class_name} onChange={set("class_name")} data-testid="student-records-class"><option value="">All classes</option><ClassOptions meta={meta} /></select>
        <select value={pick.section} onChange={set("section")} data-testid="student-records-section"><option value="">All sections</option>{meta.sections.map((s) => <option key={s}>{s}</option>)}</select>
        <select value={pick.status} onChange={set("status")} data-testid="student-records-status"><option value="">Present and absent</option><option value="P">Present only</option><option value="A">Absent only</option></select>
      </div>
      {!data ? <Loading error={error} /> : <><Card className="flush" title={`${data.records.length} attendance records · ${data.present} present, ${data.absent} absent`} testid="student-records-card">
        {data.truncated && <p className="erp-note" style={{ margin: "0 20px 12px" }}>Only the first 5,000 entries are shown. Choose a class or a shorter period to see the rest.</p>}
        {data.records.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="student-records-table"><thead><tr><th>Date</th><th>Name</th><th>Check In</th><th>Check Out</th><th>Status</th></tr></thead>
          <tbody>{data.records.map((r) => <tr key={r.date + r.id} data-testid={`student-record-${r.admission_no}-${r.date}`}><td>{shortDate(r.date)}</td>
            <td><Link className="erp-person" to={`/erp/students/${r.id}`}><Photo fileId={r.photo_file_id} name={r.name} size={34} /><span><b>{r.name}</b><small>{r.class_name} - {r.section} · Roll {r.roll_no || "—"}</small></span></Link></td>
            <ScanCell stamp={r.check_in} wa={r.whatsapp_in} /><ScanCell stamp={r.check_out} wa={r.whatsapp_out} />
            <td><span className={`erp-badge ${r.status === "P" ? "active" : "overdue"}`}>{r.status === "P" ? "Present" : "Absent"}</span>{r.status === "P" && !r.check_in && <small style={{ display: "block", color: "var(--muted)" }}>marked by hand</small>}</td></tr>)}</tbody></table></div>
          : <Empty>No student attendance was marked in this period.</Empty>}
      </Card>
        <div className="erp-grid two">{can("settings:write") && <CampusCard campus={data.campus} reload={reload} />}<StudentFaces pick={pick} canReset={can("student:write")} /></div></>}
    </div>
  );
}

export default function AttendanceHub({ initial = "" }) {
  const api = useApi();
  const { can } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const [day, setDay] = useState(todayIso());
  const tabs = [can("student:read") && ["students", "Students Attendance"], can("student:read") && ["student-records", "Student Records & Settings"], can("staffattendance:read") && ["staff", "Staff Attendance"], can("staffattendance:read") && ["records", "Staff Records & Settings"]].filter(Boolean);
  if (!tabs.length) return <Attendance />;  // teachers only mark their classes
  const tab = params.get("tab") || initial || tabs[0][0];  // "mark" has no tab of its own: it opens from the Mark Attendance button
  const report = async () => {
    const month = day.slice(0, 7);
    try {
      const blob = await api("get", `/reports/export?${new URLSearchParams({ key: tab === "students" ? "attendance" : "staff_attendance", fmt: "pdf", date_from: `${month}-01`, date_to: `${month}-31` })}`, undefined, { responseType: "blob" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob); link.download = `${tab === "students" ? "student" : "staff"}-attendance-${month}.pdf`; link.click(); URL.revokeObjectURL(link.href);
    } catch { toast.error("Could not create the report. Please try again."); }
  };
  return (
    <div data-testid="erp-attendance-hub">
      {(tab === "students" || tab === "staff") && <PageHead icon={CalendarCheck} title="Attendance Management" text="Track and manage attendance for students and staff">
        <input type="date" className="erp-dateinput" value={day} max={todayIso()} onChange={(e) => e.target.value && setDay(e.target.value)} data-testid="attendance-day-input" />
        {tab === "students" && can("attendance:write") && <button className="erp-btn ghost" onClick={() => setParams({ tab: "mark" })} data-testid="attendance-mark-button"><Pencil size={16} /> Mark Attendance</button>}
        {can("report:read") && <button className="erp-btn" onClick={report} data-testid="attendance-generate-report"><Download size={16} /> Generate Report</button>}
      </PageHead>}
      <div className="erp-tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => setParams({ tab: k })} data-testid={`attendance-tab-${k}`}>{label}</button>)}</div>
      {tab === "students" && <StudentsTab day={day} />}
      {tab === "student-records" && <StudentRecords />}
      {tab === "mark" && <Attendance />}
      {tab === "staff" && <StaffTab day={day} setDay={setDay} />}
      {tab === "records" && <StaffAttendance />}
    </div>
  );
}

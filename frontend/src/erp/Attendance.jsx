import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { CalendarCheck, CheckCheck, Save } from "lucide-react";
import { toast } from "sonner";
import { errorText, todayIso, useApi, useLoad, classOptions, sectionOptions, firstClass } from "@/erp/api";
import { Card, Empty, Loading, PageHead, ClassOptions } from "@/erp/ui";

export default function Attendance() {
  const { meta, can } = useOutletContext();
  const api = useApi();
  const [pick, setPick] = useState({ date: todayIso(), ...firstClass(meta) });
  const { data, error, reload } = useLoad(pick.class_name ? `/attendance?${new URLSearchParams(pick)}` : "");
  const [marks, setMarks] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (data) setMarks(Object.fromEntries(data.students.map((s) => [s.id, s.status]))); }, [data]);
  const set = (key) => (e) => setPick(key === "class_name" ? { ...pick, class_name: e.target.value, section: sectionOptions(meta, e.target.value)[0] } : { ...pick, [key]: e.target.value });
  const unmarked = data ? data.students.filter((s) => !marks[s.id]).length : 0;
  const allPresent = () => setMarks(Object.fromEntries(data.students.map((s) => [s.id, "P"])));
  const toggle = (id) => setMarks({ ...marks, [id]: marks[id] === "P" ? "A" : "P" });  // tap a name: present <-> absent
  const count = (code) => (data ? data.students.filter((s) => marks[s.id] === code).length : 0);
  const save = async () => {
    setSaving(true);
    try {
      const r = await api("put", "/attendance", { ...pick, records: Object.entries(marks).filter(([, v]) => v).map(([student_id, status]) => ({ student_id, status })) });
      toast.success(`Attendance saved for ${r.saved} students`); reload();
    } catch (err) { toast.error(errorText(err)); } finally { setSaving(false); }
  };
  return (
    <div data-testid="erp-attendance">
      <PageHead icon={CalendarCheck} title="Attendance" text="Mark daily attendance class by class">{can("staffattendance:read") && <Link className="erp-btn ghost" to="/erp/staff-attendance" data-testid="attendance-staff-link">Staff Attendance</Link>}<Link className="erp-btn ghost" to="/erp/attendance/report" data-testid="attendance-report-link">Monthly Report</Link></PageHead>
      <div className="erp-filters">
        <input type="date" max={todayIso()} value={pick.date} onChange={set("date")} data-testid="attendance-date-input" />
        <select value={pick.class_name} onChange={set("class_name")} data-testid="attendance-class-select"><ClassOptions meta={meta} only={classOptions(meta)} /></select>
        <select value={pick.section} onChange={set("section")} data-testid="attendance-section-select">{sectionOptions(meta, pick.class_name).map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      {!pick.class_name ? <Empty>No class is assigned to you yet. Ask the administrator to add your email and class assignments to your staff record.</Empty> : !data ? <Loading error={error} /> : <Card className="flush" title={`${pick.class_name} - ${pick.section}`} testid="attendance-card"
        action={data.students.length > 0 && <button className="erp-btn" onClick={allPresent} data-testid="attendance-all-present"><CheckCheck size={15} /> Mark all present</button>}>
        {data.students.length ? <>
          <p className="erp-note" data-testid="attendance-status-note">{data.saved ? "Attendance is already saved for this day. You can change it and save again." : "Attendance is not marked for this day yet."}</p>
          <p className="erp-note erp-attend-tip">Quick way: tap <b>Mark all present</b>, then tap the name of each absent student, and save.</p>
          <ul className="erp-attend">{data.students.map((s) => (
            <li key={s.id} className={marks[s.id] || ""} data-testid={`attendance-row-${s.roll_no}`}><button type="button" className="who" onClick={() => toggle(s.id)} data-testid={`attendance-toggle-${s.roll_no}`}><b>{s.name}</b><small>Roll No. {s.roll_no || "—"}</small></button>
              <div>{[["P", "Present"], ["A", "Absent"]].map(([code, label]) => <button key={code} className={`${code} ${marks[s.id] === code ? "active" : ""}`} onClick={() => setMarks({ ...marks, [s.id]: code })} data-testid={`attendance-${code}-${s.roll_no}`}>{label}</button>)}</div></li>
          ))}</ul>
          <div className="erp-formactions pad erp-attend-bar" data-testid="attendance-summary-bar"><span><b className="p">{count("P")} present</b> · <b className="a">{count("A")} absent</b>{unmarked ? ` · ${unmarked} not marked` : ""}</span><button className="erp-btn" disabled={saving || unmarked === data.students.length} onClick={save} data-testid="attendance-save-button"><Save size={15} /> {saving ? "Saving…" : "Save Attendance"}</button></div>
        </> : <Empty>No active students in this class and section.</Empty>}
      </Card>}
    </div>
  );
}

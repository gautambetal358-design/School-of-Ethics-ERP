import { useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, CalendarDays, FileText, GraduationCap, Printer } from "lucide-react";
import { toast } from "sonner";
import { errorText, money, shortDate, todayIso, useApi, useFileUrl, useLoad } from "@/erp/api";
import { Card, Empty, Kpi, Loading, PageHead } from "@/erp/ui";

const child = (s) => (s.gender === "Female" ? "daughter" : s.gender === "Male" ? "son" : "child");
const CERTS = {
  bonafide: ["Bonafide Certificate", (s, x) => `This is to certify that ${s.name}, ${child(s)} of ${s.father_name || "________"}, is a bonafide student of this school, studying in ${s.class_name} - ${s.section} during the academic year ${x.year}. As per the school record, the date of birth is ${s.dob ? shortDate(s.dob) : "________"} and the admission number is ${s.admission_no}.`],
  character: ["Character Certificate", (s, x) => `This is to certify that ${s.name}, ${child(s)} of ${s.father_name || "________"}, has been a student of this school in ${s.class_name} - ${s.section} during the academic year ${x.year}. To the best of my knowledge, the student bears a good moral character and conduct.`],
  dob: ["Date of Birth Certificate", (s) => `This is to certify that, according to the admission register of this school, the date of birth of ${s.name}, ${child(s)} of ${s.father_name || "________"} and ${s.mother_name || "________"}, admission number ${s.admission_no}, is ${s.dob ? shortDate(s.dob) : "________"}.`],
  noc: ["No Objection Certificate", (s, x) => `This is to certify that ${s.name}, ${child(s)} of ${s.father_name || "________"}, is a student of ${s.class_name} - ${s.section} in this school. The school has no objection to the student ${x.reason || "seeking admission to another institution"}.`],
  migration: ["Migration Certificate", (s, x) => `This is to certify that ${s.name}, ${child(s)} of ${s.father_name || "________"}, admission number ${s.admission_no}, studied in this school up to ${s.class_name} in the academic year ${x.year}. The school has no objection to the student migrating to another school or board.`],
};
const LEAVING = (s, x) => [["Admission No.", s.admission_no], ["Student's Full Name", s.name], ["Father's Name", s.father_name], ["Mother's Name", s.mother_name], ["Nationality", s.nationality], ["Religion", s.religion], ["Caste / Category", [s.caste, s.caste_category].filter(Boolean).join(" / ")],
  ["Date of Birth", s.dob && shortDate(s.dob)], ["Aadhaar No.", s.aadhaar_no], ["PEN No.", s.pen_no], ["Previous School", s.previous_school], ["Date of Admission", shortDate(s.admission_date)], ["Class in which studying", `${s.class_name} - ${s.section}`],
  ["Progress", x.progress], ["Conduct", x.conduct], ["Date of Leaving", x.leaving ? shortDate(x.leaving) : ""], ["Reason for Leaving", x.reason], ["Remarks", x.remarks]];

export function Certificate() {
  const { id } = useParams();
  const { data: s, error } = useLoad(`/students/${id}`);
  const [type, setType] = useState("bonafide");
  const api = useApi();
  const { data: settings } = useLoad("/settings");
  const letterhead = useFileUrl(settings?.letterhead_file_id);
  const [x, setX] = useState({ year: "2026-27", reason: "", leaving: todayIso(), progress: "Good", conduct: "Good", remarks: "", number: "" });
  if (!s) return <Loading error={error} />;
  const bind = (k) => ({ value: x[k], onChange: (e) => setX({ ...x, [k]: e.target.value }), "data-testid": `cert-${k}-input` });
  const title = type === "leaving" ? "School Leaving Certificate" : CERTS[type][0];
  const issue = async () => {
    try { const c = await api("post", `/students/${id}/certificates`, { kind: title, number: x.number }); setX((old) => ({ ...old, number: c.number })); toast.success(`Recorded on the student's profile (${c.number})`); setTimeout(() => window.print(), 400); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div data-testid="erp-certificate">
      <p className="erp-crumbs no-print"><Link to="/erp/students">Students</Link> › <Link to={`/erp/students/${id}`}>{s.name}</Link> › Certificates</p>
      <div className="no-print"><PageHead icon={FileText} title="Certificates" text="Pick a certificate, check the details, then print"><button className="erp-btn ghost" onClick={() => window.print()} data-testid="cert-print-button"><Printer size={16} /> Print only</button><button className="erp-btn" onClick={issue} data-testid="cert-issue-button"><Printer size={16} /> Record as Issued &amp; Print</button></PageHead>
        <div className="erp-filters">
          <select value={type} onChange={(e) => setType(e.target.value)} data-testid="cert-type-select"><option value="leaving">Leaving Certificate</option>{Object.entries(CERTS).map(([k, [name]]) => <option key={k} value={k}>{name}</option>)}</select>
          <input placeholder="Certificate No." {...bind("number")} /><input placeholder="Academic year" {...bind("year")} />
          {(type === "leaving" || type === "noc") && <input placeholder={type === "noc" ? "No objection to… (purpose)" : "Reason for leaving"} {...bind("reason")} />}
          {type === "leaving" && <><input type="date" {...bind("leaving")} /><input placeholder="Progress" {...bind("progress")} /><input placeholder="Conduct" {...bind("conduct")} /><input placeholder="Remarks" {...bind("remarks")} /></>}
        </div></div>
      <section className="erp-receipt erp-cert" data-testid="certificate-paper">
        {letterhead ? <img src={letterhead} alt="" className="erp-letterhead" data-testid="certificate-letterhead" /> : <header><GraduationCap size={40} /><div><h2>School of Ethics</h2><p>S.R.105/2, Kapasi Road, Kangaon, Th. Hinganghat, Dist. Wardha - 442304 · +91 94047 05804</p></div></header>}
        <h3>{title.toUpperCase()}</h3>
        <div className="erp-receipt-meta"><div><span>Certificate No.</span><b>{x.number || "________"}</b></div><div><span>Date</span><b>{shortDate(todayIso())}</b></div></div>
        {type === "leaving" ? <table><tbody>{LEAVING(s, x).map(([label, value], i) => <tr key={label}><td>{i + 1}. {label}</td><td>{value || "—"}</td></tr>)}</tbody></table> : <p className="erp-cert-text" data-testid="certificate-text">{CERTS[type][1](s, x)}</p>}
        <p className="erp-cert-text small">Certified that the above information is in accordance with the school register.</p>
        <footer><span>Class Teacher</span><span>Clerk</span><span>Principal (seal)</span></footer>
      </section>
    </div>
  );
}

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export function TimetableGrid() {
  const { meta } = useOutletContext();
  const { data, error } = useLoad("/registers/timetable");
  const [pick, setPick] = useState({ class_name: "Class 1", section: "A" });
  if (!data) return <Loading error={error} />;
  const rows = data.rows.filter((r) => r.class_name === pick.class_name && r.section === pick.section);
  const periods = [...new Set(rows.map((r) => r.period))].sort((a, b) => a - b);
  return (
    <div data-testid="erp-timetable">
      <p className="erp-crumbs no-print"><Link to="/erp/modules">More Modules</Link> › Timetable</p>
      <PageHead icon={CalendarDays} title="Weekly Timetable" text="Class timetable by day and period"><Link className="erp-btn ghost no-print" to="/erp/r/timetable" data-testid="timetable-edit-link">Add / edit periods</Link><button className="erp-btn no-print" onClick={() => window.print()}><Printer size={16} /> Print</button></PageHead>
      <div className="erp-filters no-print"><select value={pick.class_name} onChange={(e) => setPick({ ...pick, class_name: e.target.value })} data-testid="timetable-class-select">{meta.classes.map((c) => <option key={c}>{c}</option>)}</select>
        <select value={pick.section} onChange={(e) => setPick({ ...pick, section: e.target.value })} data-testid="timetable-section-select">{meta.sections.map((c) => <option key={c}>{c}</option>)}</select></div>
      <Card className="flush" title={`${pick.class_name} - ${pick.section}`} testid="timetable-card">
        {periods.length ? <div className="erp-table-wrap"><table className="erp-table erp-grid-table" data-testid="timetable-table"><thead><tr><th>Period</th>{DAYS.map((d) => <th key={d}>{d}</th>)}</tr></thead>
          <tbody>{periods.map((p) => <tr key={p}><td><b>{p}</b></td>{DAYS.map((d) => { const r = rows.find((row) => row.day === d && row.period === p); return <td key={d}>{r ? <><b>{r.subject}</b><small>{[r.teacher, r.room && `Room ${r.room}`, r.start_time && `${r.start_time}–${r.end_time}`].filter(Boolean).join(" · ")}</small></> : "—"}</td>; })}</tr>)}</tbody></table></div>
          : <Empty>No periods added for this class yet. Use “Add / edit periods”.</Empty>}
      </Card>
    </div>
  );
}

export function Reports() {
  const { data, error } = useLoad("/reports");
  if (!data) return <Loading error={error} />;
  const { finance: f } = data;
  return (
    <div data-testid="erp-reports">
      <PageHead icon={BarChart3} title="Reports & Analytics" text="Financial, academic, attendance and operational summary"><button className="erp-btn ghost no-print" onClick={() => window.print()}><Printer size={16} /> Print</button></PageHead>
      <div className="erp-kpis four">
        <Kpi icon={BarChart3} label="Fees Collected" value={money(f.collected)} tone="teal" testid="report-collected" /><Kpi icon={BarChart3} label="Expenses" value={money(f.expenses)} tone="orange" testid="report-expenses" />
        <Kpi icon={BarChart3} label="Net" value={money(f.collected - f.expenses)} tone="blue" testid="report-net" /><Kpi icon={BarChart3} label="Fees Outstanding" value={money(f.outstanding)} tone="pink" testid="report-outstanding" />
      </div>
      <Card title="Financial Report – by month" icon={BarChart3} testid="report-finance">
        {f.months.length ? <ResponsiveContainer width="100%" height={260}><BarChart data={f.months}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e8e8f5" /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={70} /><Tooltip formatter={(v) => money(v)} /><Legend />
          <Bar dataKey="collected" name="Fees collected" fill="#5b4be0" radius={[5, 5, 0, 0]} /><Bar dataKey="expenses" name="Expenses" fill="#f59e42" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer> : <Empty>No payments or expenses yet.</Empty>}
      </Card>
      <div className="erp-grid two">
        <Card title="Academic Report – class average by exam" icon={GraduationCap} className="flush" testid="report-academic">
          {data.academic.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Class</th><th>Exam</th><th>Students</th><th>Average</th></tr></thead><tbody>{data.academic.map((r) => <tr key={r.class_name + r.exam}><td>{r.class_name}</td><td>{r.exam}</td><td>{r.students}</td><td>{r.average}%</td></tr>)}</tbody></table></div> : <Empty>No marks entered yet.</Empty>}
        </Card>
        <div>
          <Card title="Attendance Report – by class" icon={CalendarDays} className="flush" testid="report-attendance">
            {data.attendance.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Class</th><th>Attendance</th><th>Entries</th></tr></thead><tbody>{data.attendance.map((r) => <tr key={r.class_name}><td>{r.class_name}</td><td>{r.percent}%</td><td>{r.days_marked}</td></tr>)}</tbody></table></div> : <Empty>No attendance marked yet.</Empty>}
          </Card>
          <Card title="Operational Summary" icon={BarChart3} testid="report-operational"><div className="erp-infos">{data.operational.map((o) => <div className="erp-info" key={o.label}><span>{o.label}</span><b>{o.count}</b></div>)}</div></Card>
        </div>
      </div>
    </div>
  );
}

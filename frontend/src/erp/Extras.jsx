import { QRCodeSVG } from "qrcode.react";
import { useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { CalendarCheck, Download, Printer } from "lucide-react";
import { classOptions, downloadCsv, sectionOptions, shortDate, todayIso, useLoad } from "@/erp/api";
import { Card, Empty, Loading, LOGO, PageHead, Photo, SchoolHead, ClassOptions } from "@/erp/ui";

const grade = (pct) => (pct >= 90 ? "A+" : pct >= 80 ? "A" : pct >= 70 ? "B+" : pct >= 60 ? "B" : pct >= 50 ? "C" : pct >= 35 ? "D" : "E");
const PrintBar = ({ back, label }) => (
  <div className="erp-inline no-print" style={{ marginBottom: 16 }}><Link className="erp-btn ghost" to={back}>← Back to profile</Link><button className="erp-btn" onClick={() => window.print()} data-testid="print-button"><Printer size={16} /> Print {label}</button></div>
);

export const CardFace = ({ s, orientation = "landscape" }) => (
  <section className={`erp-idcard ${orientation}`} data-testid="id-card-paper">
        <header><img src={LOGO} alt="School of Ethics" /><span>Kapasi Road, Kangaon, Hinganghat</span></header>
        <Photo fileId={s.photo_file_id} name={s.name} size={104} />
        <h2>{s.name}</h2><p>{s.class_name} - {s.section} · Roll No. {s.roll_no || "—"}</p>
        <dl><dt>Admission No.</dt><dd>{s.admission_no}</dd><dt>Date of Birth</dt><dd>{s.dob ? shortDate(s.dob) : "—"}</dd><dt>Blood Group</dt><dd>{s.blood_group || "—"}</dd><dt>Parent</dt><dd>{s.father_name || s.mother_name || "—"}</dd><dt>Contact</dt><dd>{s.mobile}</dd><dt>Address</dt><dd>{s.address || "—"}</dd></dl>
        <div className="idc-qr" data-testid="id-card-qr"><QRCodeSVG value={`SOE-STUDENT:${s.admission_no}`} size={72} /><small>Scan in the school van</small></div>
        <footer>STUDENT IDENTITY CARD · www.schoolofethics.in</footer>
      </section>
);

export function IdCard() {
  const { id } = useParams();
  const { data: s, error } = useLoad(`/students/${id}`);
  if (!s) return <Loading error={error} />;
  return (
    <div data-testid="erp-id-card">
      <PrintBar back={`/erp/students/${id}`} label="ID Card" />
      <CardFace s={s} />
    </div>
  );
}

export function ReportCard() {
  const { id } = useParams();
  const { data, error } = useLoad(`/students/${id}/profile`);
  if (!data) return <Loading error={error} />;
  const { student: s, marks, attendance } = data;
  const exams = marks.reduce((acc, m) => { (acc[m.exam] = acc[m.exam] || []).push(m); return acc; }, {});
  return (
    <div data-testid="erp-report-card">
      <PrintBar back={`/erp/students/${id}`} label="Report Card" />
      <section className="erp-receipt" data-testid="report-card-paper">
        <SchoolHead />
        <h3>REPORT CARD</h3>
        <div className="erp-receipt-meta"><div><span>Student</span><b>{s.name}</b></div><div><span>Admission No.</span><b>{s.admission_no}</b></div><div><span>Class</span><b>{s.class_name} - {s.section}</b></div><div><span>Roll No.</span><b>{s.roll_no || "—"}</b></div>
          <div><span>Attendance</span><b>{attendance.percent === null ? "—" : `${attendance.percent}% (${attendance.present} of ${attendance.present + attendance.absent} days)`}</b></div><div><span>Date</span><b>{shortDate(todayIso())}</b></div></div>
        {Object.keys(exams).length ? Object.entries(exams).map(([exam, rows]) => {
          const got = rows.reduce((t, m) => t + m.marks, 0), max = rows.reduce((t, m) => t + m.max_marks, 0), pct = Math.round((got * 100) / max);
          return <table key={exam}><thead><tr><th>{exam} — Subject</th><th>Marks</th></tr></thead><tbody>{rows.map((m) => <tr key={m.id}><td>{m.subject} ({grade((m.marks * 100) / m.max_marks)})</td><td>{m.marks} / {m.max_marks}</td></tr>)}<tr className="total"><td>Total — {pct}% · Grade {grade(pct)}</td><td>{got} / {max}</td></tr></tbody></table>;
        }) : <Empty>No marks entered yet.</Empty>}
        <footer><span>Class Teacher</span><span>Principal</span></footer>
      </section>
    </div>
  );
}

export function AttendanceReport() {
  const { meta, can } = useOutletContext();
  const first = classOptions(meta)[0] || "Class 1";
  const [pick, setPick] = useState({ class_name: first, section: sectionOptions(meta, first)[0] || "A", month: todayIso().slice(0, 7) });
  const { data, error } = useLoad(`/attendance/report?${new URLSearchParams(pick)}`);
  const set = (k) => (e) => setPick({ ...pick, [k]: e.target.value, ...(k === "class_name" ? { section: sectionOptions(meta, e.target.value)[0] } : {}) });
  const present = data ? data.rows.reduce((n, r) => n + r.present, 0) : 0;
  const absent = data ? data.rows.reduce((n, r) => n + r.absent, 0) : 0;
  const percent = present + absent ? Math.round((present * 100) / (present + absent)) : null;
  return (
    <div data-testid="erp-attendance-report">
      <p className="erp-crumbs"><Link to="/erp/attendance">Attendance</Link> › Monthly Report</p>
      <PageHead icon={CalendarCheck} title="Monthly Attendance Report" text="Present and absent days per student">
        {data && <button className="erp-btn ghost" onClick={() => downloadCsv(`attendance-${pick.month}.csv`, [["Roll No", "Student", "Present", "Absent", "%"], ...data.rows.map((r) => [r.roll_no, r.name, r.present, r.absent, r.percent ?? ""])])} data-testid="attendance-report-export"><Download size={16} /> Export</button>}
      </PageHead>
      {can("selfattendance:mark") && <div className="erp-tabs" role="tablist"><button role="tab" className="on" data-testid="report-tab-student">Student</button><Link role="tab" to="/erp/my-attendance" data-testid="report-tab-teacher">My Attendance</Link></div>}
      <div className="erp-filters"><input type="month" value={pick.month} onChange={set("month")} data-testid="report-month-input" />
        <select value={pick.class_name} onChange={set("class_name")} data-testid="report-class-select"><ClassOptions meta={meta} only={classOptions(meta)} /></select>
        <select value={pick.section} onChange={set("section")} data-testid="report-section-select">{sectionOptions(meta, pick.class_name).map((s) => <option key={s}>{s}</option>)}</select></div>
      {data && <Card testid="attendance-report-summary"><div className="ap-donut">
        <div className="ap-ring" style={{ "--pct": percent ?? 0 }}><b data-testid="attendance-report-percent">{percent === null ? "—" : `${percent}%`}</b></div>
        <div><h3>Class Attendance ({pick.class_name} - {pick.section})</h3>
          <ul><li><i className="g" />Present days<b>{present}</b></li><li><i className="r" />Absent days<b>{absent}</b></li><li><i className="b" />Students<b>{data.rows.length}</b></li></ul></div></div></Card>}
      {!data ? <Loading error={error} /> : <Card className="flush" testid="attendance-report-card">
        {data.rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="attendance-report-table"><thead><tr><th>Roll No.</th><th>Student</th><th>Present</th><th>Absent</th><th>Attendance</th></tr></thead>
          <tbody>{data.rows.map((r) => <tr key={r.id}><td>{r.roll_no || "—"}</td><td>{r.name}</td><td>{r.present}</td><td>{r.absent}</td><td>{r.percent === null ? "Not marked" : `${r.percent}%`}</td></tr>)}</tbody></table></div> : <Empty>No students in this class and section.</Empty>}
      </Card>}
    </div>
  );
}

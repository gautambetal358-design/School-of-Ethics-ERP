import { useRef, useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Mail, MapPin, Phone, CalendarCheck, ClipboardList, FileText, Pencil, Printer, Trash2, Upload, User, Users, Wallet, Zap } from "lucide-react";
import { toast } from "sonner";
import { chooseYear, errorText, money, shortDate, timeAgo, useApi, useLoad } from "@/erp/api";
import { Badge, Card, Empty, Loading, Photo } from "@/erp/ui";
import { BlobImg } from "@/erp/AppCommon";

// The face a teacher registered for face attendance (kept apart from the profile photo).
function FaceCard({ id }) {
  const { data } = useLoad(`/app/student-faces/${id}`);
  if (!data) return null;
  return (
    <Card title="Registered Face (for attendance)" icon={User} className="no-print" testid="profile-registered-face">
      {data.registered_at ? <div className="ap-profile" style={{ marginBottom: 0 }}><BlobImg path={`/app/student-faces/${id}/photo`} name="" className="lg" /><div><p style={{ margin: 0 }}><b>Registered on {shortDate(data.registered_at)}</b></p><p>by {data.by_name || "teacher"}</p></div></div>
        : <Empty>No face registered yet. A teacher registers it in the phone app under Mark Student Attendance → Register Faces.</Empty>}
    </Card>
  );
}

const DOC_LABEL = { photo: "Student Photo", birth_certificate: "Birth Certificate", transfer_certificate: "Transfer Certificate", identity: "Identity Document", other: "Other Document" };
const grade = (pct) => (pct >= 90 ? "A+" : pct >= 80 ? "A" : pct >= 70 ? "B+" : pct >= 60 ? "B" : pct >= 50 ? "C" : pct >= 35 ? "D" : "E");
const Info = ({ label, value }) => <div className="erp-info"><span>{label}</span><b>{value || "—"}</b></div>;

function Documents({ studentId, files, reload }) {
  const api = useApi();
  const { can } = useOutletContext();
  const input = useRef(null);
  const [kind, setKind] = useState("birth_certificate");
  const [busy, setBusy] = useState(false);
  const open = async (f) => {
    try { window.open(URL.createObjectURL(await api("get", `/files/${f.id}`, undefined, { responseType: "blob" })), "_blank"); } catch (err) { toast.error(errorText(err)); }
  };
  const upload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const body = new FormData();
    body.append("kind", kind);
    body.append("file", file);
    setBusy(true);
    try { await api("post", `/students/${studentId}/files`, body); toast.success("Document uploaded"); reload(); } catch (err) { toast.error(errorText(err)); } finally { setBusy(false); e.target.value = ""; }
  };
  const remove = async (f) => {
    if (!window.confirm(`Remove ${f.original_filename}?`)) return;
    try { await api("delete", `/files/${f.id}`); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <Card title="Documents" icon={FileText} testid="profile-documents">
      {files.length ? <ul className="erp-list">{files.map((f) => (
        <li key={f.id}><i className="dot student" /><div><b>{DOC_LABEL[f.kind]}</b><span>{f.original_filename} · {shortDate(f.created_at)}</span></div>
          <button className="erp-link" onClick={() => open(f)} data-testid={`doc-open-${f.id}`}>Open</button>
          {can("file:delete") && <button className="erp-icon danger" onClick={() => remove(f)} data-testid={`doc-delete-${f.id}`}><Trash2 size={15} /></button>}</li>
      ))}</ul> : <Empty>No documents uploaded.</Empty>}
      <div className="erp-inline no-print">
        <select value={kind} onChange={(e) => setKind(e.target.value)} data-testid="doc-kind-select">{Object.entries(DOC_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        <button className="erp-btn ghost" disabled={busy} onClick={() => input.current.click()} data-testid="doc-upload-button"><Upload size={15} /> {busy ? "Uploading…" : "Upload"}</button>
        <input ref={input} type="file" hidden accept="application/pdf,image/jpeg,image/png,image/webp" onChange={upload} data-testid="doc-upload-input" />
      </div>
    </Card>
  );
}

export default function StudentProfile() {
  const { id } = useParams();
  const { meta, can } = useOutletContext();
  const { data, error, reload } = useLoad(`/students/${id}/profile`);
  if (!data) return <Loading error={error} />;
  const { student: s, fees, payments, attendance, marks, files, activities, certificates, certificate_requests = [] } = data;
  const exams = marks.reduce((acc, m) => { (acc[m.exam] = acc[m.exam] || []).push(m); return acc; }, {});
  return (
    <div data-testid="erp-student-profile">
      <p className="erp-crumbs no-print"><Link to="/erp/students">Students</Link> › Student Profile</p>
      <section className="erp-card erp-profilehead">
        <Photo fileId={s.photo_file_id} name={s.name} size={110} />
        <Badge>{s.status}</Badge>
        <div><h1 data-testid="profile-student-name">{s.name}</h1>
          <p>Roll No. : <b>{s.roll_no || "—"}</b> &nbsp;|&nbsp; Class : <b>{s.class_name} - {s.section}</b> &nbsp;|&nbsp; Adm. No. : <b>{s.admission_no}</b></p>
          <p className="erp-yearchips no-print" data-testid="profile-years">{data.years.map((y) => <button key={y.academic_year} className={y.academic_year === data.academic_year ? "on" : ""} onClick={() => chooseYear(y.academic_year, meta.current_year)} title={`${y.class_name} - ${y.section}`} data-testid={`profile-year-${y.academic_year}`}>{y.academic_year} · {y.class_name}</button>)}
            {data.result.published && <span className={`erp-badge ${data.result.result === "Pass" ? "active" : "overdue"}`} data-testid="profile-result">Result {data.academic_year}: {data.result.result === "Pass" ? "Passed" : "Failed"}</span>}
            {data.result.published && !data.result.promoted && !s.past_year && can("promotion:manage") && <Link className="erp-link" to="/erp/promotion" data-testid="profile-promote-link">Promote to next year →</Link>}</p></div>
        <div className="erp-contact" data-testid="profile-contact"><span><Phone size={16} /> {s.mobile}</span><span><Mail size={16} /> {s.email || "No email"}</span><span><MapPin size={16} /> {s.address || "No address"}</span></div>
        <div className="erp-pagehead-actions no-print">
          <Link className="erp-btn" to={`/erp/students/${id}/edit`} data-testid="profile-edit-button"><Pencil size={15} /> Edit Profile</Link>
          <button className="erp-btn ghost" onClick={() => window.print()} data-testid="profile-print-button"><Printer size={15} /> Print</button>
          <Link className="erp-btn ghost" to={`/erp/students/${id}/id-card`} data-testid="profile-id-card-button">ID Card</Link>
          <Link className="erp-btn ghost" to={`/erp/students/${id}/report-card`} data-testid="profile-report-card-button">Report Card</Link>
          <Link className="erp-btn ghost" to="/erp/certificates" data-testid="profile-certificates-button">Certificates</Link>
          <Link className="erp-btn ghost" to={`/erp/students/${id}/application-form`} data-testid="profile-application-form-button">Application Form</Link>
          <Link className="erp-btn ghost" to={`/erp/students/${id}/admission-receipt`} data-testid="profile-admission-receipt-button">Admission Receipt</Link>
        </div>
      </section>
      <div className="erp-grid three">
        <Card title="Personal Information" icon={User}>
          <div className="erp-infos"><Info label="Date of Birth" value={s.dob && shortDate(s.dob)} /><Info label="Gender" value={s.gender} /><Info label="Blood Group" value={s.blood_group} /><Info label="Nationality" value={s.nationality} />
            <Info label="Admission Date" value={shortDate(s.admission_date)} /><Info label="Medium" value={s.medium} /><Info label="Previous School" value={s.previous_school} /><Info label="Medical" value={s.medical_condition} />
            <Info label="Aadhaar No." value={s.aadhaar_no} /><Info label="APAAR / ABC ID" value={s.apaar_id} /><Info label="PEN No." value={s.pen_no} /><Info label="Religion" value={s.religion} />
            <Info label="Caste" value={s.caste} /><Info label="Caste Category" value={s.caste_category} /><Info label="Previous Class" value={s.previous_class} /><Info label="Leaving Certificate No." value={s.leaving_certificate_no} />
            <Info label="Last Exam Passed" value={s.last_exam_passed} /><Info label="Birth Place" value={s.birth_place} /><Info label="Mother Tongue" value={s.mother_tongue} /><Info label="Admission Quota" value={s.admission_quota} /></div>
          <Info label="Address" value={s.address} />
        </Card>
        <FaceCard id={id} />
        <Card title="Attendance" icon={CalendarCheck} testid="profile-attendance">
          <div className="erp-stats"><div><b>{attendance.percent === null ? "—" : `${attendance.percent}%`}</b><span>Overall</span></div><div><b>{attendance.present}</b><span>Present days</span></div><div><b>{attendance.absent}</b><span>Absent days</span></div></div>
          {attendance.monthly.length ? <ResponsiveContainer width="100%" height={150}><BarChart data={attendance.monthly}><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis allowDecimals={false} width={24} tick={{ fontSize: 11 }} /><Tooltip />
            <Bar dataKey="present" name="Present" stackId="a" fill="#1583d8" /><Bar dataKey="absent" name="Absent" stackId="a" fill="#f59e42" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer> : <Empty>No attendance marked yet.</Empty>}
        </Card>
        <Card title="Fees & Finance" icon={Wallet} testid="profile-fees" action={<Link className="erp-link no-print" to={`/erp/students/${id}/fees`} data-testid="profile-fee-details-link">View Details →</Link>}>
          <div className="erp-stats"><div><b>{money(fees.paid)}</b><span>Total paid</span></div><div><b>{money(fees.outstanding)}</b><span>Outstanding</span></div><div className={fees.overdue ? "warn" : ""}><b>{money(fees.overdue)}</b><span>Overdue</span></div></div>
          {payments.length ? <ul className="erp-list">{payments.slice(0, 3).map((p) => <li key={p.id}><i className="dot fee" /><div><b>{money(p.amount)} · {p.mode}</b><span>{shortDate(p.date)} · {p.receipt_no}</span></div></li>)}</ul> : <Empty>No payments yet.</Empty>}
        </Card>
      </div>
      <div className="erp-grid two">
        <Card title="Examination Results" icon={ClipboardList} className="flush" testid="profile-marks">
          {marks.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Exam</th><th>Subject</th><th>Marks</th><th>%</th><th>Grade</th></tr></thead>
            <tbody>{Object.entries(exams).flatMap(([exam, rows]) => {
              const got = rows.reduce((t, m) => t + m.marks, 0), max = rows.reduce((t, m) => t + m.max_marks, 0);
              return [...rows.map((m) => { const pct = Math.round((m.marks * 100) / m.max_marks); return <tr key={m.id}><td>{exam}</td><td>{m.subject}</td><td>{m.marks} / {m.max_marks}</td><td>{pct}%</td><td><Badge>{grade(pct)}</Badge></td></tr>; }),
                <tr key={exam} className="total"><td>{exam}</td><td>Total</td><td>{got} / {max}</td><td>{Math.round((got * 100) / max)}%</td><td><Badge>{grade((got * 100) / max)}</Badge></td></tr>];
            })}</tbody></table></div> : <Empty>No marks entered yet.</Empty>}
        </Card>
        <div>
          <Card title="Parent / Guardian Information" icon={Users}>
            <div className="erp-infos"><Info label="Father's Name" value={s.father_name} /><Info label="Mother's Name" value={s.mother_name} /><Info label="Father's Occupation" value={s.father_occupation} /><Info label="Mother's Occupation" value={s.mother_occupation} /><Info label="Father's Income" value={s.father_income} /><Info label="Mother's Income" value={s.mother_income} />
              <Info label="Father's Mobile" value={s.father_mobile} /><Info label="Mother's Mobile" value={s.mother_mobile} /><Info label="Primary Contact" value={s.mobile} /><Info label="Emergency Contact" value={s.emergency_contact} /><Info label="Email" value={s.email} /><Info label="Remarks" value={s.remarks} /></div>
          </Card>
          <Card title="Student Bank Account Details" icon={Wallet}>
            <div className="erp-infos"><Info label="Account Holder" value={s.bank_account_holder} /><Info label="Account Number" value={s.bank_account_no} /><Info label="Bank & Branch" value={s.bank_name} /><Info label="IFSC" value={s.bank_ifsc} /></div>
          </Card>
          <Documents studentId={id} files={files} reload={reload} />
          <Card title="Certificate History & Requests" icon={FileText} testid="profile-certificates-issued">
            {certificates.length ? <ul className="erp-list">{certificates.map((c) => <li key={c.id}><i className="dot exam" /><div><b>{c.kind}</b><span>No. {c.number} · {shortDate(c.issued_on)} · by {c.issued_by || "—"}</span></div>{c.application_id && <Link className="erp-link no-print" to={`/erp/students/${id}/certificates?app=${c.application_id}`}>Print / Download</Link>}</li>)}</ul> : <Empty>No certificate has been issued yet.</Empty>}
            {certificate_requests.length > 0 && <ul className="erp-list">{certificate_requests.map((r) => <li key={r.id}><i className={`dot ${r.status === "Rejected" ? "fee" : r.status === "Issued" ? "exam" : "student"}`} /><div><b>{r.title} · {r.status}</b><span>Request {r.app_no} · applied {shortDate(r.created_at)}{r.number ? ` · No. ${r.number}` : ""}{r.comment ? ` · ${r.comment}` : ""}</span></div></li>)}</ul>}
          </Card>
          <Card title="Recent Activities" icon={Zap} className="no-print">
            {activities.length ? <ul className="erp-list">{activities.map((a) => <li key={a.id}><i className={`dot ${a.kind}`} /><div><b>{a.text}</b><span>{timeAgo(a.created_at)}</span></div></li>)}</ul> : <Empty>Nothing yet.</Empty>}
          </Card>
        </div>
      </div>
    </div>
  );
}

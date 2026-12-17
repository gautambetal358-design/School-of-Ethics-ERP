import { useRef, useState } from "react";
import { Link, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { UserButton } from "@clerk/react";
import { BookOpen, Download, GraduationCap, IdCard as IdIcon, Inbox, Printer, RefreshCw, Settings as SettingsIcon, Upload, Wallet, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { downloadCsv, errorText, money, parseCsv, shortDate, timeAgo, useApi, useFileUrl, useLoad } from "@/erp/api";
import { Badge, Card, Empty, Field, Kpi, Loading, PageHead } from "@/erp/ui";
import { CardFace } from "@/erp/Extras";

const LOGO = "https://customer-assets-4nw71qhi.emergentagent.net/job_school-of-ethics--5xzac5iv/artifacts/97faa00faa8d6c94_logo2.jpg";
const TEMPLATE = ["name", "class_name", "section", "roll_no", "mobile", "father_name", "mother_name", "dob", "gender", "admission_no", "email", "address"];
const PrintBtn = ({ label = "Print" }) => <button className="erp-btn no-print" onClick={() => window.print()} data-testid="print-button"><Printer size={16} /> {label}</button>;

// ---------- Students page: recent activities + quick actions ----------
export function ActivitiesCard() {
  const [all, setAll] = useState(false);
  const { data } = useLoad(`/activities?limit=${all ? 60 : 6}`);
  return (
    <Card title="Recent Activities" icon={Zap} testid="students-activities" action={<button className="erp-link" onClick={() => setAll(!all)} data-testid="activities-view-all">{all ? "Show less" : "View All →"}</button>}>
      {data?.length ? <ul className="erp-list">{data.map((a) => <li key={a.id}><i className={`dot ${a.kind}`} /><div><b>{a.text}</b><span>{timeAgo(a.created_at)}</span></div></li>)}</ul> : <Empty>Nothing yet.</Empty>}
    </Card>
  );
}

function BulkDialog({ students, onClose, onDone }) {
  const { meta } = useOutletContext();
  const api = useApi();
  const [form, setForm] = useState({ class_name: "", section: "", status: "" });
  const pick = (key, label, options) => <Field label={label}><select value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} data-testid={`bulk-${key}-select`}><option value="">No change</option>{options.map((o) => <option key={o}>{o}</option>)}</select></Field>;
  const submit = async (e) => {
    e.preventDefault();
    if (!window.confirm(`Change ${students.length} students shown in the list?`)) return;
    try { const r = await api("post", "/students/bulk-update", { ...form, ids: students.map((s) => s.id) }); toast.success(`${r.updated} students updated`); onDone(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div className="erp-modal" data-testid="bulk-dialog"><form onSubmit={submit}>
      <header><h2>Bulk Update</h2><button type="button" className="erp-icon" onClick={onClose}><X size={18} /></button></header>
      <p>This changes all <b>{students.length}</b> students currently shown in the list. Use the class, section and status filters first to choose who is included (for example, to promote a whole class).</p>
      <div className="erp-fields">{pick("class_name", "New Class", meta.classes)}{pick("section", "New Section", meta.sections)}{pick("status", "New Status", meta.statuses)}</div>
      <div className="erp-formactions" style={{ marginTop: 16 }}><button type="button" className="erp-btn ghost" onClick={onClose}>Cancel</button><button className="erp-btn" disabled={!students.length} data-testid="bulk-apply-button">Apply to {students.length} students</button></div>
    </form></div>
  );
}

export function QuickActions({ students, onExport, reload, query }) {
  const api = useApi();
  const input = useRef(null);
  const [bulk, setBulk] = useState(false);
  const importFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const r = await api("post", "/students/import", { rows: parseCsv(await file.text()) });
      (r.errors.length ? toast.warning : toast.success)(`${r.created} students imported${r.errors.length ? `, ${r.errors.length} rows skipped: ${r.errors.slice(0, 3).join(" | ")}` : ""}`, { duration: 9000 });
      reload();
    } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <Card title="Quick Actions" testid="students-quick-actions">
      <div className="erp-quick">
        <button className="q1" onClick={() => input.current.click()} data-testid="quick-import"><Upload size={24} /><b>Import Students</b></button>
        <button className="q2" onClick={onExport} data-testid="quick-export"><Download size={24} /><b>Export List</b></button>
        <button className="q3" onClick={() => setBulk(true)} data-testid="quick-bulk"><RefreshCw size={24} /><b>Bulk Update</b></button>
        <Link className="q4" to={`/erp/id-cards?${query}`} data-testid="quick-id-cards"><IdIcon size={24} /><b>Generate ID Cards</b></Link>
      </div>
      <p className="erp-note" style={{ margin: "12px 0 0" }}>Import needs a CSV file with these column headings. <button className="erp-link" onClick={() => downloadCsv("students-template.csv", [TEMPLATE, ["Student Name", "Class 1", "A", "1", "+91 90000 00000", "", "", "2020-06-15", "Male", "", "", ""]])} data-testid="import-template">Download template</button></p>
      <input ref={input} type="file" hidden accept=".csv,text/csv" onChange={importFile} data-testid="import-file-input" />
      {bulk && <BulkDialog students={students} onClose={() => setBulk(false)} onDone={() => { setBulk(false); reload(); }} />}
    </Card>
  );
}

// ---------- Administration ----------
export function Administration() {
  const tiles = [["/erp/admissions", "Admissions", "Website enquiries and admit as student", Inbox], ["/erp/r/applications", "Applications & Verification", "Applications with document check", Inbox],
    ["/erp/general-register", "General Register", "Printable register of all students", BookOpen], ["/erp/id-cards", "ID Cards", "Print ID cards for a class", IdIcon],
    ["/erp/students", "Certificates", "Open a student, then choose Certificates or Admission Receipt", GraduationCap], ["/erp/r/transfers", "Transfers", "Students transferred out", RefreshCw]];
  return (
    <div data-testid="erp-administration">
      <PageHead icon={BookOpen} title="Administration" text="Admissions, general register, ID cards & certificates" />
      <div className="erp-modgrid">{tiles.map(([to, title, text, Icon]) => <Link key={title} to={to} className="erp-modcard" data-testid={`admin-tile-${title.toLowerCase().split(" ")[0]}`}><Icon size={22} color="#1583d8" /><b>{title}</b><span>{text}</span></Link>)}</div>
    </div>
  );
}

function useClassPick() {
  const { meta } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const set = (key) => (e) => { const next = new URLSearchParams(params); e.target.value ? next.set(key, e.target.value) : next.delete(key); setParams(next, { replace: true }); };
  const bar = (
    <div className="erp-filters no-print">
      <select value={params.get("class_name") || ""} onChange={set("class_name")} data-testid="pick-class-select"><option value="">All Classes</option>{meta.classes.map((c) => <option key={c}>{c}</option>)}</select>
      <select value={params.get("section") || ""} onChange={set("section")} data-testid="pick-section-select"><option value="">All Sections</option>{meta.sections.map((c) => <option key={c}>{c}</option>)}</select>
    </div>
  );
  return { bar, query: new URLSearchParams({ class_name: params.get("class_name") || "", section: params.get("section") || "" }).toString(), chosen: params.get("class_name") };
}

export function GeneralRegister() {
  const { bar, query } = useClassPick();
  const { data, error } = useLoad(`/students?${query}`);
  return (
    <div data-testid="erp-general-register">
      <PageHead icon={BookOpen} title="General Register" text="Register of all students as per school record"><PrintBtn /></PageHead>
      {bar}
      {!data ? <Loading error={error} /> : <Card className="flush" testid="general-register-card">{data.students.length ? <div className="erp-table-wrap"><table className="erp-table erp-grid-table" data-testid="general-register-table">
        <thead><tr><th>Reg. No.</th><th>Student's Full Name</th><th>Father / Mother</th><th>Date of Birth</th><th>Birth Place</th><th>Religion / Caste</th><th>Aadhaar No.</th><th>Admission Date</th><th>Class</th><th>Previous School</th><th>Status</th></tr></thead>
        <tbody>{data.students.map((s) => <tr key={s.id}><td>{s.admission_no}</td><td><b>{s.name}</b></td><td>{s.father_name || "—"}<small>{s.mother_name}</small></td><td>{s.dob ? shortDate(s.dob) : "—"}</td><td>{s.birth_place || "—"}</td>
          <td>{[s.religion, s.caste, s.caste_category].filter(Boolean).join(" / ") || "—"}</td><td>{s.aadhaar_no || "—"}</td><td>{shortDate(s.admission_date)}</td><td>{s.class_name} - {s.section}</td><td>{s.previous_school || "—"}</td><td>{s.status}</td></tr>)}</tbody>
      </table></div> : <Empty>No students.</Empty>}</Card>}
    </div>
  );
}

export function IdCards() {
  const { bar, query, chosen } = useClassPick();
  const { data, error } = useLoad(chosen ? `/students?${query}&status=Active` : "");
  return (
    <div data-testid="erp-id-cards">
      <PageHead icon={IdIcon} title="Generate ID Cards" text="Choose a class, then print all cards together"><PrintBtn label="Print ID Cards" /></PageHead>
      {bar}
      {!chosen ? <Empty>Choose a class to load its ID cards.</Empty> : !data ? <Loading error={error} /> : data.students.length ? <div className="erp-cardsheet" data-testid="id-cards-sheet">{data.students.map((s) => <CardFace key={s.id} s={s} />)}</div> : <Empty>No active students in this class.</Empty>}
    </div>
  );
}

// ---------- Admission confirmation receipt (office + student copy) ----------
const Row = ({ a, av, b, bv }) => <><span>{a}</span><b>: {av || "-"}</b><span>{b}</span><b>: {bv || "-"}</b></>;
function ReceiptCopy({ s, year, label }) {
  return (
    <section className="erp-adm">
      <div className="erp-adm-tag">[{label}]</div>
      <header><div className="top"><span>इमेल: school.ethics358@gmail.com</span><span>नोंदणी क्र. : २७०८०४०४६००१ (पूर्व-प्राथ.)</span></div>
        <img src={LOGO} alt="School of Ethics" /><small>श्री शिव शक्ती एज्युकेशन सोसायटी, नागपूर</small><small>प्लॉट नं. १, सर्व नं.१०५/२, कानगांव, तह.हिंगणघाट, जि.वर्धा-४४२१०१</small></header>
      <h3>Admission Confirmation Receipt</h3>
      <div className="erp-adm-line"><b>Registration No : {s.admission_no}</b><b>Mobile No. : {s.mobile}</b><b>Admission Date : {shortDate(s.admission_date)}</b></div>
      <div className="erp-adm-body"><p>Dear <b>{s.name}</b></p><p>Your admission has been confirmed in class <b>{s.class_name}</b> in division <b>{s.section}</b> for academic year <b>{year}</b> under quota <b>{s.admission_quota || "Regular"}</b>.</p></div>
      <div className="erp-adm-body"><p><b>Admission Confirmed based on below information</b></p>
        <div className="erp-adm-grid"><Row a="Caste" av={s.caste} b="Category" bv={s.caste_category} /><Row a="Gender" av={s.gender} b="Aadhaar Card No." bv={s.aadhaar_no} /><Row a="Birth Date" av={s.dob && shortDate(s.dob)} b="Birth Place" bv={s.birth_place} /><Row a="Mother tongue" av={s.mother_tongue} b="Nationality" bv={s.nationality} /></div></div>
      <footer><span>Cashier's Sign</span><span>Parent Sign / Student Sign</span></footer>
    </section>
  );
}

export function AdmissionReceipt() {
  const { id } = useParams();
  const { data: s, error } = useLoad(`/students/${id}`);
  const { data: settings } = useLoad("/settings");
  if (!s || !settings) return <Loading error={error} />;
  return (
    <div data-testid="erp-admission-receipt">
      <div className="erp-inline no-print" style={{ marginBottom: 16 }}><Link className="erp-btn ghost" to={`/erp/students/${id}`}>← Back to profile</Link><PrintBtn label="Print Receipt" /></div>
      <div className="erp-adm-pair" data-testid="admission-receipt-paper"><ReceiptCopy s={s} year={settings.academic_year} label="Office Copy" /><ReceiptCopy s={s} year={settings.academic_year} label="Student Copy" /></div>
    </div>
  );
}

// ---------- Cash voucher / salary slip (from the expenses and payroll lists) ----------
export function PrintDoc() {
  const { key, id } = useParams();
  const { data, error } = useLoad(`/registers/${key}`);
  if (!data) return <Loading error={error} />;
  const r = data.rows.find((row) => row.id === id);
  if (!r) return <Empty>Record not found.</Empty>;
  const slip = key === "payroll";
  const lines = slip ? [["Basic Pay", r.basic], ["Allowances", r.allowances || 0], ["Deductions", -(r.deductions || 0)]] : [[`${r.category} — ${r.description}`, r.amount]];
  const meta = slip ? [["Employee", r.employee_name], ["Month", r.month], ["Paid On", r.paid_on ? shortDate(r.paid_on) : "—"], ["Status", r.status]] : [["Voucher Date", shortDate(r.date)], ["Paid To", r.paid_to || "—"], ["Payment Mode", r.mode || "Cash"], ["Bill / Reference", r.reference || "—"]];
  return (
    <div data-testid="erp-print-doc">
      <div className="erp-inline no-print" style={{ marginBottom: 16 }}><Link className="erp-btn ghost" to={`/erp/r/${key}`}>← Back</Link><PrintBtn label={slip ? "Print Salary Slip" : "Print Voucher"} /></div>
      <section className="erp-receipt" data-testid="print-doc-paper">
        <header><GraduationCap size={40} /><div><h2>School of Ethics</h2><p>S.R.105/2, Kapasi Road, Kangaon, Th. Hinganghat, Dist. Wardha - 442304</p></div></header>
        <h3>{slip ? "SALARY SLIP" : "CASH / PAYMENT VOUCHER"}</h3>
        <div className="erp-receipt-meta">{meta.map(([a, b]) => <div key={a}><span>{a}</span><b>{b}</b></div>)}</div>
        <table><thead><tr><th>Particulars</th><th>Amount (₹)</th></tr></thead><tbody>{lines.map(([a, b]) => <tr key={a}><td>{a}</td><td>{money(b)}</td></tr>)}<tr className="total"><td>{slip ? "Net Pay" : "Total Paid"}</td><td data-testid="print-doc-total">{money(slip ? r.net_pay : r.amount)}</td></tr></tbody></table>
        <footer><span>{slip ? "Employee's Signature" : "Receiver's Signature"}</span><span>Accountant</span><span>Principal</span></footer>
      </section>
    </div>
  );
}

// ---------- Settings ----------
export function Settings() {
  const { can } = useOutletContext();
  const api = useApi();
  const { data, error, reload } = useLoad("/settings");
  const [form, setForm] = useState(null);
  const letterhead = useFileUrl(data?.letterhead_file_id);
  if (!data) return <Loading error={error} />;
  const f = form || data;
  const editable = can("settings:write");
  const bind = (k) => ({ value: f[k], disabled: !editable, onChange: (e) => setForm({ ...f, [k]: e.target.value }), "data-testid": `settings-${k.replace("_", "-")}-input` });
  const save = async (e) => { e.preventDefault(); try { await api("put", "/settings", { upi_id: f.upi_id, upi_name: f.upi_name, academic_year: f.academic_year }); toast.success("Settings saved"); setForm(null); reload(); } catch (err) { toast.error(errorText(err)); } };
  const upload = async (e) => {
    const body = new FormData();
    body.append("file", e.target.files[0]);
    e.target.value = "";
    try { await api("post", "/settings/letterhead", body); toast.success("Letterhead uploaded"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div data-testid="erp-settings">
      <PageHead icon={SettingsIcon} title="Settings" text="Academic year, UPI details and certificate letterhead" />
      {!editable && <p className="erp-note">Only an administrator can change settings.</p>}
      <div className="erp-grid two">
        <Card title="School & Payment"><form onSubmit={save}><div className="erp-fields">
          <Field label="Academic Year" required><input required {...bind("academic_year")} placeholder="2026-2027" /></Field>
          <Field label="UPI ID for fee QR code"><input {...bind("upi_id")} placeholder="schoolname@bank" /></Field>
          <Field label="UPI Payee Name" wide><input {...bind("upi_name")} /></Field></div>
          <p className="erp-note" style={{ marginTop: 12 }}>The UPI ID is shown as a scan-and-pay QR code on the Collect Fee screen. The ERP cannot see your bank account, so staff must check the money has arrived before recording the payment.</p>
          {editable && <div className="erp-formactions"><button className="erp-btn" data-testid="settings-save-button">Save Settings</button></div>}</form>
        </Card>
        <Card title="Certificate Letterhead" testid="settings-letterhead">
          <p className="erp-note">Upload an image of your letterhead (JPG or PNG, full page width). It is printed at the top of every certificate in place of the plain school heading.</p>
          {letterhead ? <img src={letterhead} alt="Letterhead" className="erp-letterhead" data-testid="letterhead-preview" /> : <Empty>No letterhead uploaded.</Empty>}
          {editable && <div className="erp-inline"><label className="erp-btn ghost" style={{ position: "relative", overflow: "hidden" }}><Upload size={15} /> Upload Letterhead<input type="file" accept="image/jpeg,image/png,image/webp" onChange={upload} style={{ position: "absolute", inset: 0, opacity: 0 }} data-testid="letterhead-input" /></label>
            {data.letterhead_file_id && <button className="erp-btn ghost" onClick={async () => { await api("delete", "/settings/letterhead"); reload(); }} data-testid="letterhead-remove">Remove</button>}</div>}
        </Card>
      </div>
    </div>
  );
}

// ---------- Parent / student portal ----------
export function Portal({ me }) {
  const { data, error } = useLoad("/portal");
  if (!data) return <Loading error={error} />;
  return (
    <div className="erp erp-portal" data-testid="erp-portal"><div className="erp-main">
      <header className="erp-top"><b style={{ flex: 1 }}>School of Ethics · Parent & Student Portal</b><Link to="/" className="erp-site-link">Website</Link><UserButton /></header>
      <main className="erp-content">
        {!data.children.length ? <div className="erp-card" data-testid="erp-pending-screen"><h2 style={{ marginTop: 0 }}>Waiting for approval</h2><p>You are signed in as <b>{me.email}</b>. <b>Parents and students:</b> ask the school office to add this email address to the student's record, then refresh this page to see fees, attendance and results. <b>School staff:</b> ask the administrator to give this account access on the Users page.</p></div>
          : data.children.map(({ student: s, fees, payments, attendance, marks }) => (
            <section key={s.id} data-testid={`portal-child-${s.admission_no}`}>
              <div className="erp-greet"><h1>{s.name}</h1><p>{s.class_name} - {s.section} · Roll No. {s.roll_no || "—"} · Admission No. {s.admission_no}</p></div>
              <div className="erp-kpis four"><Kpi icon={Wallet} label="Total Fees" value={money(fees.total)} /><Kpi icon={Wallet} label="Paid" value={money(fees.paid)} tone="teal" /><Kpi icon={Wallet} label="Outstanding" value={money(fees.outstanding)} tone="orange" /><Kpi icon={GraduationCap} label="Attendance" value={attendance.percent === null ? "—" : `${attendance.percent}%`} hint={`${attendance.present} present, ${attendance.absent} absent`} tone="blue" /></div>
              <div className="erp-grid two">
                <Card title="Fee Dues" className="flush"><div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Fee</th><th>Due Date</th><th>Amount</th><th>Balance</th><th>Status</th></tr></thead><tbody>{fees.dues.map((d) => <tr key={d.name}><td>{d.name}</td><td>{shortDate(d.due_date)}</td><td>{money(d.amount)}</td><td>{money(d.balance)}</td><td><Badge>{d.status}</Badge></td></tr>)}</tbody></table></div>
                  {payments.length > 0 && <p className="erp-note" style={{ padding: "12px 20px 0" }}>Payments: {payments.map((p) => `${money(p.amount)} on ${shortDate(p.date)} (${p.receipt_no})`).join(", ")}</p>}</Card>
                <Card title="Exam Results" className="flush">{marks.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Exam</th><th>Subject</th><th>Marks</th></tr></thead><tbody>{marks.map((m) => <tr key={m.id}><td>{m.exam}</td><td>{m.subject}</td><td>{m.marks} / {m.max_marks}</td></tr>)}</tbody></table></div> : <Empty>No results yet.</Empty>}</Card>
              </div>
            </section>))}
      </main>
    </div></div>
  );
}

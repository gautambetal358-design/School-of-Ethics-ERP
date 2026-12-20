import { useRef, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { BookOpen, ChevronDown, FileSpreadsheet, Printer, RefreshCw, Search, Upload } from "lucide-react";
import { toast } from "sonner";
import { downloadCsv, errorText, shortDate, useApi, useLoad } from "@/erp/api";
import { dateInWords } from "@/erp/More";
import { Card, Empty, Field, Loading, LOGO, PageHead } from "@/erp/ui";

const PER_PAGE = 200;
const EXCEL_HEADS = ["admission_no", "name", "father_name", "mother_name", "class_name", "section", "mobile", "dob", "gender", "nationality", "mother_tongue", "religion", "caste", "caste_category",
  "birth_place", "aadhaar_no", "pen_no", "previous_school", "previous_class", "admission_date"];
const dmy = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("-") : "-");
const titleCase = (text) => text.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
const split = (s) => {
  const parts = s.name.trim().split(/\s+/);
  return { first: parts[0], surname: parts.length > 1 ? parts[parts.length - 1] : "", father: parts.length > 2 ? parts.slice(1, -1).join(" ") : (s.father_name || "").replace(/^(mr|shri)\.?\s+/i, "").split(" ")[0] };
};
// One digit per box, as on the paper register.
const Boxes = ({ value, size }) => { const chars = (value || "").replace(/\s/g, "").slice(0, size).split(""); return <span className="gr-boxes">{Array.from({ length: size }).map((_, i) => <i key={i}>{chars[i] || ""}</i>)}</span>; };
const Stack = ({ items }) => <div className="gr-stack">{items.map((v, i) => <span key={i}>{v || "-"}</span>)}</div>;

function RegisterTable({ students, start, fullName }) {
  return (
    <section className="gr-paper" data-testid="general-register-paper">
      <header><img src={LOGO} alt="" /><div><small>Shri Shiv Shakti Education Society</small><h2>SCHOOL OF ETHICS</h2><small>Plot No. 1, S.R.105/2, Kapasi Road, Kangaon, Th-Hinganghat, Dist-Wardha-442101</small><h3>General Register</h3></div></header>
      <table className="gr-table" data-testid="general-register-table">
        <thead><tr><th>Sr. No.</th><th>GR No</th><th className="left">Student Name<br />Mother Name<br />Student Id (PEN)<br />UID No. (Aadhaar No.)</th><th>Nationality<hr />Mother Tongue</th><th>Religion<hr />Caste<hr />Sub Caste</th><th>Birth Place</th><th>Date Of Birth</th>
          <th>Previous School Name and Class</th><th>Admission Date</th><th>Admitted In Class</th><th>Progress</th><th>Conduct</th><th>Reason for Leaving School</th><th>Class From Which Left</th><th>Leaving Date</th><th>Parent's Sign</th></tr></thead>
        <tbody>{students.map((s, i) => { const n = split(s); return (
          <tr key={s.id} data-testid={`gr-row-${s.admission_no}`}>
            <td>{start + i + 1}</td><td>{s.admission_no}</td>
            <td className="left"><dl>
              {fullName ? <><dt>Student Name</dt><dd>{s.name}</dd></> : <><dt>Surname</dt><dd>{n.surname || "-"}</dd><dt>Student Name</dt><dd>{n.first}</dd></>}
              <dt>Father Name</dt><dd>{fullName ? s.father_name || "-" : n.father || "-"}</dd><dt>Mother Name</dt><dd>{s.mother_name || "-"}</dd>
              <dt>PEN</dt><dd className="plain"><Boxes value={s.pen_no} size={19} /></dd><dt>UID No</dt><dd className="plain"><Boxes value={s.aadhaar_no} size={12} /></dd></dl></td>
            <td><Stack items={[s.nationality, s.mother_tongue]} /></td><td><Stack items={[s.religion, s.caste_category, s.caste]} /></td><td>{s.birth_place || "-"}</td>
            <td>{dmy(s.dob)}{s.dob && <small>({titleCase(dateInWords(s.dob))})</small>}</td>
            <td><Stack items={[s.previous_school, s.previous_class]} /></td><td>{dmy(s.admission_date)}</td><td>{s.class_name}</td><td>{s.gr_progress || "-"}</td><td>{s.gr_conduct || "-"}</td><td>{s.leaving_reason || "-"}</td><td>{s.left_class || "-"}</td><td>{dmy(s.leaving_date)}</td><td /></tr>); })}</tbody>
      </table>
    </section>
  );
}

function SearchTab() {
  const { meta } = useOutletContext();
  const [pick, setPick] = useState({ q: "", class_name: "", section: "" });
  const [typed, setTyped] = useState("");
  const [page, setPage] = useState(0);
  const [fullName, setFullName] = useState(false);
  const { data, error } = useLoad(`/students?${new URLSearchParams(pick)}`);
  if (!data) return <Loading error={error} />;
  const rows = [...data.students].sort((a, b) => a.admission_no.localeCompare(b.admission_no, undefined, { numeric: true }));
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const current = Math.min(page, pages - 1);
  const set = (k) => (e) => { setPick({ ...pick, [k]: e.target.value }); setPage(0); };
  return (
    <>
      <form className="erp-filters no-print" onSubmit={(e) => { e.preventDefault(); setPick({ ...pick, q: typed }); setPage(0); }}>
        <div className="erp-search"><Search size={18} /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search by student name or GR number" data-testid="gr-search-input" /></div>
        <select value={pick.class_name} onChange={set("class_name")} data-testid="gr-class-filter"><option value="">All Classes</option>{meta.classes.map((c) => <option key={c}>{c}</option>)}</select>
        <select value={pick.section} onChange={set("section")} data-testid="gr-section-filter"><option value="">All Sections</option>{meta.sections.map((c) => <option key={c}>{c}</option>)}</select>
        <button className="erp-btn" data-testid="gr-search-button">Search</button>
      </form>
      <div className="gr-bar no-print">
        <div className="gr-pages" data-testid="gr-pages">{Array.from({ length: pages }).map((_, i) => <button key={i} className={i === current ? "on" : ""} onClick={() => setPage(i)} data-testid={`gr-page-${i + 1}`}>{i * PER_PAGE + 1} to {Math.min((i + 1) * PER_PAGE, Math.max(rows.length, 1))}</button>)}</div>
        <label className="gr-check"><span>(FirstName-MiddleName-LastName)</span><input type="checkbox" checked={fullName} onChange={(e) => setFullName(e.target.checked)} data-testid="gr-fullname-check" /></label>
        <button className="erp-btn" onClick={() => window.print()} data-testid="gr-print-button">Print <Printer size={16} /></button>
      </div>
      {rows.length ? <RegisterTable students={rows.slice(current * PER_PAGE, (current + 1) * PER_PAGE)} start={current * PER_PAGE} fullName={fullName} /> : <Empty>No students match in academic year {meta.academic_year}.</Empty>}
    </>
  );
}

const ENTRY = [["nationality", "Nationality"], ["mother_tongue", "Mother Tongue"], ["religion", "Religion"], ["caste_category", "Caste"], ["caste", "Sub Caste"], ["birth_place", "Birth Place"], ["pen_no", "Student Id (PEN)"], ["aadhaar_no", "UID No. (Aadhaar No.)"],
  ["previous_school", "Previous School Name"], ["previous_class", "Previous Class"], ["admission_date", "Admission Date", "date"], ["gr_progress", "Progress"], ["gr_conduct", "Conduct"], ["leaving_reason", "Reason for Leaving School"], ["left_class", "Class From Which Left"], ["leaving_date", "Leaving Date", "date"]];

// Step 1: the register list of the selected academic year. Step 2: the chosen student's General Register details.
function EntryTab() {
  const api = useApi();
  const { meta } = useOutletContext();
  const [pick, setPick] = useState({ q: "", class_name: "" });
  const [typed, setTyped] = useState("");
  const [student, setStudent] = useState(null);
  const [form, setForm] = useState({});
  const { data, error, reload } = useLoad(`/students?${new URLSearchParams(pick)}`);
  if (!data) return <Loading error={error} />;
  const choose = (s) => { setStudent(s); setForm(Object.fromEntries(ENTRY.map(([k]) => [k, s[k] || ""]))); };
  const save = async (e) => {
    e.preventDefault();
    try { await api("put", `/general-register/${student.id}`, form); toast.success(`General Register entry saved for ${student.name}`); setStudent(null); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  if (student) return (
    <form onSubmit={save} data-testid="gr-entry-form">
      <button type="button" className="erp-btn ghost" onClick={() => setStudent(null)} data-testid="gr-entry-back">← Back to register list</button>
      <Card className="panel" title={`General Register Entry · GR No. ${student.admission_no}`} icon={BookOpen}>
        <p className="erp-yearnote"><b>{student.name}</b> · {student.class_name} - {student.section} · Academic year {meta.academic_year} · Father: {student.father_name || "—"} · Mother: {student.mother_name || "—"} · Date of birth: {dmy(student.dob)}</p>
        <div className="erp-fields four">{ENTRY.map(([k, label, type]) => <Field key={k} label={label}><input type={type || "text"} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} data-testid={`gr-entry-${k}`} /></Field>)}</div>
        <p className="erp-note">Name, parents, date of birth and class are changed from the student’s own form (Students → Edit).</p>
        <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={() => setStudent(null)}>Cancel</button><button className="erp-btn" data-testid="gr-entry-save">Save Register Entry</button></div>
      </Card>
    </form>
  );
  const rows = [...data.students].sort((a, b) => a.admission_no.localeCompare(b.admission_no, undefined, { numeric: true }));
  return (
    <>
      <p className="erp-yearnote" data-testid="gr-entry-year">Register list of academic year <b>{meta.academic_year}</b>. Change the year with the Academic Year box at the top, then choose a student to fill the General Register details.</p>
      <form className="erp-filters" onSubmit={(e) => { e.preventDefault(); setPick({ ...pick, q: typed }); }}>
        <div className="erp-search"><Search size={18} /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search by student name or GR number" data-testid="gr-entry-search" /></div>
        <select value={pick.class_name} onChange={(e) => setPick({ ...pick, class_name: e.target.value })} data-testid="gr-entry-class"><option value="">All Classes</option>{meta.classes.map((c) => <option key={c}>{c}</option>)}</select>
        <button className="erp-btn">Search</button>
      </form>
      <Card className="flush" title={`${rows.length} students in ${meta.academic_year}`} testid="gr-entry-list">
        {rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="gr-entry-table"><thead><tr><th>GR No</th><th>Student Name</th><th>Class</th><th>Date of Birth</th><th>Admission Date</th><th>Register Entry</th><th /></tr></thead>
          <tbody>{rows.map((s) => { const filled = ENTRY.filter(([k]) => s[k]).length; return <tr key={s.id} data-testid={`gr-entry-row-${s.admission_no}`}><td><b>{s.admission_no}</b></td><td>{s.name}</td><td>{s.class_name} - {s.section}</td><td>{dmy(s.dob)}</td><td>{dmy(s.admission_date)}</td>
            <td><span className={`erp-badge ${filled >= 8 ? "active" : "on-hold"}`}>{filled} of {ENTRY.length} filled</span></td><td><button className="erp-btn ghost" onClick={() => choose(s)} data-testid={`gr-entry-choose-${s.admission_no}`}>Choose</button></td></tr>; })}</tbody></table></div>
          : <Empty>No students in academic year {meta.academic_year}.</Empty>}
      </Card>
    </>
  );
}

function ScanTab({ mode }) {
  const api = useApi();
  const { can } = useOutletContext();
  const { data, error, reload } = useLoad("/general-register/scans");
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState(null);
  const input = useRef(null);
  if (!data) return <Loading error={error} />;
  const open = async (f) => {
    try { const blob = await api("get", `/files/${f.id}`, undefined, { responseType: "blob" }); window.open(URL.createObjectURL(blob), "_blank", "noopener"); } catch (err) { toast.error(errorText(err)); }
  };
  const upload = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    const name = target ? target.title : title.trim();
    try {
      await api("post", `/general-register/scans?${new URLSearchParams({ title: name, ...(target ? { replace_id: target.id } : {}) })}`, body);
      toast.success(target ? `Scan copy changed: ${name}` : `Scan copy uploaded: ${name}`); setTitle(""); setTarget(null); reload();
    } catch (err) { toast.error(errorText(err)); }
  };
  const choose = (scan) => { if (!scan && !title.trim()) return toast.error("Type a title first, for example GR No. 1 to 200"); setTarget(scan); input.current.click(); };
  return (
    <Card title={mode === "change" ? "Change GR Scan Copy" : "Upload GR Scan Copy"} icon={Upload} testid="gr-scan-card">
      <p className="erp-note" style={{ marginTop: 0 }}>Keep scanned pages of the paper General Register here (PDF or image, up to 8 MB each).{mode === "change" ? " Press Change next to a scan to replace it with a new file." : ""}</p>
      {mode === "upload" && can("student:write") && <div className="erp-inline" style={{ marginBottom: 14 }}><input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} placeholder="Title, e.g. GR No. 1 to 200" data-testid="gr-scan-title-input" />
        <button className="erp-btn" onClick={() => choose(null)} data-testid="gr-scan-upload-button"><Upload size={16} /> Choose file and upload</button></div>}
      <input ref={input} type="file" hidden accept="application/pdf,image/jpeg,image/png,image/webp" onChange={upload} data-testid="gr-scan-file-input" />
      {data.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="gr-scan-table"><thead><tr><th>Title</th><th>File</th><th>Uploaded</th><th /></tr></thead>
        <tbody>{data.map((f) => <tr key={f.id} data-testid={`gr-scan-${f.id}`}><td><b>{f.title}</b></td><td>{f.original_filename}</td><td>{shortDate(f.created_at)}</td>
          <td><div className="erp-inline" style={{ margin: 0 }}><button className="erp-link" onClick={() => open(f)} data-testid={`gr-scan-open-${f.id}`}>Open</button>
            {mode === "change" && can("student:write") && <button className="erp-btn ghost" onClick={() => choose(f)} data-testid={`gr-scan-change-${f.id}`}><RefreshCw size={14} /> Change</button>}</div></td></tr>)}</tbody></table></div>
        : <Empty>No scan copies uploaded yet.</Empty>}
    </Card>
  );
}

function ExcelTab() {
  const api = useApi();
  const { meta } = useOutletContext();
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const upload = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const body = new FormData();
    body.append("file", file);
    setBusy(true);
    try { const r = await api("post", "/general-register/excel", body); setResult(r); (r.errors.length ? toast.warning : toast.success)(`${r.created} students added to the register`); } catch (err) { toast.error(errorText(err)); } finally { setBusy(false); }
  };
  return (
    <Card title="Upload General Register Excel" icon={FileSpreadsheet} testid="gr-excel-card">
      <p className="erp-note" style={{ marginTop: 0 }}>Upload an Excel file (.xlsx) whose first row has these headings. Each row is added as a student in academic year <b>{meta.academic_year}</b> (change the year with the Academic Year box at the top, or add an <b>academic_year</b> column). Only name, class_name and mobile are compulsory.</p>
      <p className="gr-heads">{EXCEL_HEADS.join(" · ")}</p>
      <div className="erp-inline">
        <label className="erp-btn" style={{ position: "relative", overflow: "hidden" }}><Upload size={16} /> {busy ? "Uploading…" : "Choose Excel file"}<input type="file" accept=".xlsx" disabled={busy} onChange={upload} style={{ position: "absolute", inset: 0, opacity: 0 }} data-testid="gr-excel-input" /></label>
        <button className="erp-link" onClick={() => downloadCsv("general-register-headings.csv", [EXCEL_HEADS, ["101", "Sanvi Vaibhav Kharabe", "Vaibhav", "Monali", "Nursery", "A", "+91 90000 00000", "2022-04-21", "Female", "Indian", "Marathi", "Hindu", "Kunbi", "OBC", "Hinganghat", "", "", "", "", "2026-06-19"]])} data-testid="gr-excel-template">Download sample headings (open in Excel and save as .xlsx)</button>
      </div>
      {result && <div className="gr-result" data-testid="gr-excel-result"><b>{result.created} students added.</b>{result.errors.length > 0 && <><span> {result.errors.length} rows were skipped:</span><ul>{result.errors.slice(0, 50).map((x) => <li key={x}>{x}</li>)}</ul></>}</div>}
    </Card>
  );
}

export default function GeneralRegister() {
  const { meta, can } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const [menu, setMenu] = useState(false);
  const tab = params.get("tab") || "search";
  const go = (t) => { setParams({ tab: t }); setMenu(false); };
  const Tab = ({ id, children }) => <button role="tab" className={tab === id ? "on" : ""} onClick={() => go(id)} data-testid={`gr-tab-${id}`}>{children}</button>;
  return (
    <div data-testid="erp-general-register">
      <div className="no-print"><PageHead icon={BookOpen} title="General Register" text={`Register of students · academic year ${meta.academic_year}`} />
        <div className="erp-tabs" role="tablist">
          {can("student:write") && <Tab id="entry">General Register Entry</Tab>}
          <Tab id="search">General Register Search</Tab>
          <div className="gr-menu"><button role="tab" className={tab.startsWith("scan") ? "on" : ""} onClick={() => setMenu(!menu)} data-testid="gr-tab-scan">General Register Scan Copy <ChevronDown size={15} /></button>
            {menu && <div data-testid="gr-scan-menu"><button onClick={() => go("scan-upload")} data-testid="gr-menu-upload">Upload GR Scan Copy</button><button onClick={() => go("scan-change")} data-testid="gr-menu-change">Change GR Scan Copy</button></div>}</div>
          {can("student:write") && <Tab id="excel">Upload General Register Excel</Tab>}
        </div></div>
      {tab === "entry" && <EntryTab />}
      {tab === "search" && <SearchTab />}
      {tab === "scan-upload" && <ScanTab mode="upload" />}
      {tab === "scan-change" && <ScanTab mode="change" />}
      {tab === "excel" && <ExcelTab />}
    </div>
  );
}

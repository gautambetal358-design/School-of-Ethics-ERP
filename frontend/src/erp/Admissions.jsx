import { useRef, useState } from "react";
import { Link, useOutletContext, useSearchParams } from "react-router-dom";
import { Eye, Inbox, Plus, Trash2, Upload, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { downloadCsv, errorText, parseCsv, shortDate, useApi, useLoad } from "@/erp/api";
import StudentForm from "@/erp/StudentForm";
import { Badge, Card, Empty, Field, Loading, PageHead } from "@/erp/ui";

const TABS = [["enquiries", "Online Admission Enquiries"], ["add", "Add New Student"], ["new", "Old Student"]];
const BLANK = { name: "", student_name: "", phone: "", email: "", programme: "", source: "School Level", reference_name: "", message: "" };
const PAST_TEMPLATE = ["academic_year", "admission_no", "name", "class_name", "section", "roll_no", "mobile", "father_name", "mother_name", "dob", "gender", "status"];

function EnquiryDialog({ sources, onClose, onDone }) {
  const api = useApi();
  const [form, setForm] = useState(BLANK);
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), "data-testid": `enquiry-${k}-input` });
  const save = async (e) => { e.preventDefault(); try { await api("post", "/admissions", form); toast.success("Enquiry added"); onDone(); } catch (err) { toast.error(errorText(err)); } };
  return (
    <div className="erp-modal" data-testid="enquiry-dialog"><form className="wide" onSubmit={save}>
      <header><h2>Add Enquiry</h2><button type="button" className="erp-iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button></header>
      <div className="erp-fields">
        <Field label="Student Name"><input {...bind("student_name")} /></Field>
        <Field label="Parent / Guardian Name" required><input required minLength={2} {...bind("name")} /></Field>
        <Field label="Phone" required><input required minLength={5} {...bind("phone")} placeholder="+91" /></Field>
        <Field label="Email"><input type="email" {...bind("email")} /></Field>
        <Field label="Class Applied For" required><input required minLength={2} {...bind("programme")} placeholder="e.g. Class 3" /></Field>
        <Field label="Enquiry Source" required><select {...bind("source")}>{sources.map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label="Reference Name"><input {...bind("reference_name")} placeholder="Who referred this family" /></Field>
        <Field label="Note"><input {...bind("message")} /></Field>
      </div>
      <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={onClose}>Cancel</button><button className="erp-btn" data-testid="enquiry-save-button">Save Enquiry</button></div>
    </form></div>
  );
}

function ViewDialog({ e, onClose }) {
  const rows = [["Enquiry ID", e.enquiry_no], ["Enquiry Date", shortDate(e.created_at)], ["Source", e.source], ["Reference Name", e.reference_name], ["Student Name", e.student_name], ["Parent Name", e.name],
    ["Class Applied For", e.programme], ["Phone", e.phone], ["Email", e.email], ["Status", e.stage], ["Message", e.message], ["Office Note", e.note]];
  return (
    <div className="erp-modal" onClick={onClose} data-testid="enquiry-view-dialog"><form onSubmit={(ev) => ev.preventDefault()} onClick={(ev) => ev.stopPropagation()}>
      <header><h2>Enquiry {e.enquiry_no}</h2><button type="button" className="erp-iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button></header>
      <dl className="erp-dl">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}</dl>
    </form></div>
  );
}

function Enquiries({ onConvert }) {
  const api = useApi();
  const { can } = useOutletContext();
  const { data, error, reload } = useLoad("/admissions");
  const [adding, setAdding] = useState(false);
  const [viewing, setViewing] = useState(null);
  if (!data) return <Loading error={error} />;
  const move = async (row, stage) => { try { await api("patch", `/admissions/${row.id}`, { stage, note: row.note }); toast.success(`${row.enquiry_no}: ${stage}`); reload(); } catch (err) { toast.error(errorText(err)); } };
  const remove = async (row) => {
    if (!window.confirm(`Delete enquiry ${row.enquiry_no} from ${row.name}?`)) return;
    try { await api("delete", `/admissions/${row.id}`); toast.success("Enquiry deleted"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <>
      <div className="erp-inline between"><div className="erp-chips big" data-testid="enquiry-counts">{data.stages.map((s) => <span key={s}>{s}: <b>{data.counts[s]}</b></span>)}</div>
        {can("admission:write") && <button className="erp-btn" onClick={() => setAdding(true)} data-testid="enquiry-add-button"><Plus size={16} /> Add Enquiry</button>}</div>
      <Card className="flush" testid="admissions-card">
        {data.enquiries.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="admissions-table">
          <thead><tr><th>Enquiry ID</th><th>Reference Name</th><th>Source</th><th>Student Name</th><th>Parent Name</th><th>Class Applied</th><th>Phone</th><th>Email</th><th>Enquiry Date</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{data.enquiries.map((e) => (
            <tr key={e.id} data-testid={`admission-row-${e.id}`}>
              <td><b>{e.enquiry_no}</b></td><td>{e.reference_name || "—"}</td><td>{e.source}</td><td>{e.student_name || "—"}</td><td>{e.name}</td><td>{e.programme}</td>
              <td><a className="erp-link" href={`tel:${e.phone}`}>{e.phone}</a></td><td>{e.email || "—"}</td><td>{shortDate(e.created_at)}</td>
              <td>{e.student_id || !can("admission:write") ? <Badge>{e.stage}</Badge> : <select value={e.stage} onChange={(ev) => move(e, ev.target.value)} data-testid={`admission-stage-${e.id}`}>{data.stages.filter((s) => s !== "Converted").map((s) => <option key={s}>{s}</option>)}</select>}</td>
              <td className="erp-actions">
                <button title="View" onClick={() => setViewing(e)} data-testid={`admission-view-${e.id}`}><Eye size={16} /></button>
                {e.student_id ? <Link className="erp-link" to={`/erp/students/${e.student_id}`} data-testid={`admission-student-${e.id}`}>Student</Link>
                  : can("student:write") && <button title="Convert to Student" className="go" onClick={() => onConvert(e.id)} data-testid={`admission-admit-${e.id}`}><UserPlus size={16} /></button>}
                {can("admission:write") && !e.student_id && <button title="Delete" className="danger" onClick={() => remove(e)} data-testid={`admission-delete-${e.id}`}><Trash2 size={16} /></button>}
              </td>
            </tr>))}</tbody>
        </table></div> : <Empty>No enquiries yet. Enquiries from the website and the app appear here automatically.</Empty>}
      </Card>
      {adding && <EnquiryDialog sources={data.sources} onClose={() => setAdding(false)} onDone={() => { setAdding(false); reload(); }} />}
      {viewing && <ViewDialog e={viewing} onClose={() => setViewing(null)} />}
    </>
  );
}

function NewAdmissions() {
  const api = useApi();
  const { meta } = useOutletContext();
  const pastYears = meta.years.filter((y) => y < meta.current_year);
  const [pastYear, setPastYear] = useState(pastYears[0] || "");
  const [form, setForm] = useState(false);
  const input = useRef(null);
  const { data, error, reload } = useLoad(`/students?year=${meta.current_year}`);
  if (!data) return <Loading error={error} />;
  const admitted = data.students.filter((s) => (s.admission_date || "") >= `${meta.current_year.slice(0, 4)}-01-01`).sort((a, b) => (b.admission_date || "").localeCompare(a.admission_date || ""));
  const importFile = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const rows = parseCsv(await file.text());
      const bad = rows.findIndex((r) => !/^\d{4}-\d{4}$/.test(r.academic_year || "") || r.academic_year >= meta.current_year);
      if (bad >= 0) return toast.error(`Row ${bad + 2}: academic_year must be a past year written like 2024-2025`);
      const r = await api("post", "/students/import", { rows });
      (r.errors.length ? toast.warning : toast.success)(`${r.created} previous-year records imported${r.errors.length ? `, ${r.errors.length} rows skipped: ${r.errors.slice(0, 3).join(" | ")}` : ""}`, { duration: 9000 });
      reload();
    } catch (err) { toast.error(errorText(err)); }
  };
  if (form) return (<><button className="erp-btn ghost" onClick={() => setForm(false)} data-testid="past-student-back">← Back to Old Student</button><StudentForm embedded lockedYear={pastYear} /></>);
  return (
    <>
      <Card title="Old Student · Previous Year Records" testid="past-year-card">
        <p className="erp-note" style={{ marginTop: 0 }}>Add students of an earlier academic year. If the admission number already belongs to a student, that year is added to the student’s history; otherwise a new record is created in that year.</p>
        <div className="erp-inline">
          <select value={pastYear} onChange={(e) => setPastYear(e.target.value)} data-testid="past-year-select">{pastYears.map((y) => <option key={y}>{y}</option>)}</select>
          <button className="erp-btn" disabled={!pastYear} onClick={() => setForm(true)} data-testid="past-student-add-button"><UserPlus size={16} /> Add Previous Year Student</button>
          <button className="erp-btn ghost" onClick={() => input.current.click()} data-testid="past-import-button"><Upload size={16} /> Bulk Import Previous Year Data</button>
          <button className="erp-link" onClick={() => downloadCsv("previous-year-template.csv", [PAST_TEMPLATE, [pastYear || "2025-2026", "SOE2025/0001", "Student Name", "Class 1", "A", "1", "+91 90000 00000", "", "", "2019-06-15", "Male", "Active"]])} data-testid="past-template-button">Download CSV template</button>
          <input ref={input} type="file" hidden accept=".csv,text/csv" onChange={importFile} data-testid="past-import-input" />
        </div>
      </Card>
      <Card className="flush" title={`New admissions in ${meta.current_year} (${admitted.length})`} testid="new-admissions-card">
        {admitted.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="new-admissions-table"><thead><tr><th>Admission Date</th><th>Admission No.</th><th>Student</th><th>Class</th><th>Parent</th><th>Phone</th></tr></thead>
          <tbody>{admitted.map((s) => <tr key={s.id}><td>{shortDate(s.admission_date)}</td><td>{s.admission_no}</td><td><Link className="erp-link" to={`/erp/students/${s.id}`}>{s.name}</Link></td><td>{s.class_name} - {s.section}</td><td>{s.father_name || s.mother_name || "—"}</td><td>{s.mobile}</td></tr>)}</tbody></table></div>
          : <Empty>No students admitted in {meta.current_year} yet.</Empty>}
      </Card>
    </>
  );
}

export default function Admissions() {
  const { meta, can } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "enquiries";
  const go = (next, enquiry) => setParams(enquiry ? { tab: next, enquiry } : { tab: next });
  return (
    <div data-testid="erp-admissions">
      <PageHead icon={Inbox} title="Admissions" text="Enquiries from the website and app, new students and previous year records" />
      <div className="erp-tabs" role="tablist">{TABS.filter(([k]) => k === "enquiries" || can("student:write")).map(([k, label]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => go(k)} data-testid={`admissions-tab-${k}`}>{label}</button>)}</div>
      {tab === "enquiries" && <Enquiries onConvert={(id) => go("add", id)} />}
      {tab === "add" && <StudentForm key={params.get("enquiry") || "new"} embedded lockedYear={meta.current_year} enquiry={params.get("enquiry") || ""} />}
      {tab === "new" && <NewAdmissions />}
    </div>
  );
}

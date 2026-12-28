import { useState } from "react";
import { Link, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { Award, Check, FileText, Paperclip, Printer, Search, Send, X, Clock3, ShieldCheck, LockKeyhole } from "lucide-react";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { toast } from "sonner";
import { errorText, shortDate, todayIso, useApi, useLoad } from "@/erp/api";
import { Badge, Card, ClassOptions, Empty, Field, Kpi, Loading, PageHead, SchoolHead } from "@/erp/ui";

const when = (iso) => (iso ? new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
const printLink = (a) => (a.person_type === "student" ? `/erp/students/${a.person_id}/certificates?app=${a.id}` : `/erp/staff-certificates/${a.id}`);

function useOpenFile() {
  const api = useApi();
  return async (id, which) => {
    try { const blob = await api("get", `/certificates/${id}/file/${which}`, undefined, { responseType: "blob" }); window.open(URL.createObjectURL(blob), "_blank", "noopener"); } catch (err) { toast.error(errorText(err)); }
  };
}

// ---------- New application ----------
function ApplyForm({ type, kinds, onDone }) {
  const api = useApi();
  const [q, setQ] = useState("");
  const [person, setPerson] = useState(null);
  const [form, setForm] = useState({ kind: Object.keys(kinds)[0], purpose: "" });
  const [files, setFiles] = useState({ application: null, fir: null });
  const [busy, setBusy] = useState(false);
  const { meta } = useOutletContext();
  const [pick, setPick] = useState({ year: meta.academic_year, class_name: "" });
  const { data } = useLoad(type === "student" ? (pick.class_name ? `/students?year=${pick.year}&class_name=${encodeURIComponent(pick.class_name)}` : "") : "/staff");
  const { data: past } = useLoad(person && type === "student" ? `/certificates?person_type=student&person_id=${person.id}` : "");
  const found = (type === "student" ? data?.students || [] : data?.staff || []).filter((p) => `${p.name} ${p.employee_no || ""} ${p.admission_no || ""} ${p.roll_no || ""}`.toLowerCase().includes(q.toLowerCase()));
  const duplicate = form.kind === "leaving" && past?.applications.some((a) => a.kind === "leaving" && a.status === "Issued");
  const submit = async (e) => {
    e.preventDefault();
    if (!person) return toast.error(`Choose the ${type === "student" ? "student" : "staff member"} first`);
    if (form.kind === "leaving" && form.purpose.trim().length < 3) return toast.error("Enter the reason for leaving");
    const body = new FormData();
    Object.entries({ person_type: type, person_id: person.id, ...form }).forEach(([k, v]) => body.append(k, v));
    body.append("application", files.application);
    if (files.fir) body.append("fir", files.fir);
    setBusy(true);
    try { await api("post", "/certificates", body); toast.success("Application sent for the principal's approval"); onDone(); } catch (err) { toast.error(errorText(err)); setBusy(false); }
  };
  return (
    <Card title="New Certificate Application" icon={FileText} testid="cert-apply-card"><form onSubmit={submit} data-testid="cert-apply-form">
      {person ? <p className="ap-state on" data-testid="cert-person-chosen"><b>{person.name}</b> · {person.admission_no || person.employee_no} · {type === "student" ? `${person.class_name} - ${person.section}` : person.designation || "Staff"} <button type="button" className="erp-link" onClick={() => setPerson(null)} data-testid="cert-person-change">Change</button></p> : (<>
        {type === "student" && <div className="erp-fields" style={{ marginBottom: 14 }}>
          <Field label="1. Academic Year" required><select value={pick.year} onChange={(e) => setPick({ ...pick, year: e.target.value })} data-testid="cert-year-select">{meta.years.map((y) => <option key={y} value={y}>{y}{y === meta.current_year ? " (current)" : ""}</option>)}</select></Field>
          <Field label="2. Class" required><select value={pick.class_name} onChange={(e) => setPick({ ...pick, class_name: e.target.value })} data-testid="cert-class-select"><option value="">Choose Class</option><ClassOptions meta={meta} /></select></Field></div>}
        <b style={{ display: "block", marginBottom: 8 }}>{type === "student" ? (pick.class_name ? `3. Choose a student of ${pick.class_name} (${pick.year})` : "Choose the academic year and class to see the students") : "Choose a teacher or staff member"}</b>
        {(type === "staff" || pick.class_name) && <div className="erp-search"><Search size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={type === "student" ? "Search in this class by name, roll or admission number…" : "Search teacher or staff by name…"} data-testid="cert-person-search" /></div>}
        {data && !found.length && <p className="erp-note" data-testid="cert-person-none">{type === "student" ? `No student found in ${pick.class_name} for ${pick.year}.` : "No teacher or staff member matches. Add them first in Teachers & Staff."}</p>}
        {found.length > 0 && <ul className="ct-pick" style={{ maxHeight: 340, overflowY: "auto" }} data-testid="cert-person-results">{found.map((p) => <li key={p.id}><button type="button" onClick={() => setPerson(p)} data-testid={`cert-person-${p.admission_no || p.employee_no}`}><b>{p.name}</b><span>{p.admission_no || p.employee_no} · {type === "student" ? `${p.class_name} - ${p.section}` : p.designation || "Staff"}</span></button></li>)}</ul>}</>)}
      <div className="erp-fields" style={{ marginTop: 14 }}>
        <Field label="Certificate" required><select value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })} data-testid="cert-kind-select">{Object.entries(kinds).map(([k, title]) => <option key={k} value={k}>{title}</option>)}</select></Field>
        <Field label={form.kind === "leaving" ? "Reason for Leaving" : "Purpose / Reason"} required={form.kind === "leaving"}><input maxLength={300} required={form.kind === "leaving"} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} data-testid="cert-purpose-input" /></Field>
        <Field label="Written Application Received (PDF or photo)" required><input type="file" required accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFiles({ ...files, application: e.target.files[0] || null })} data-testid="cert-application-input" /></Field>
        {form.kind === "leaving" && <Field label={`FIR Copy${duplicate ? "" : " (only for a duplicate copy)"}`} required={duplicate}><input type="file" required={duplicate} accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFiles({ ...files, fir: e.target.files[0] || null })} data-testid="cert-fir-input" /></Field>}
      </div>
      {duplicate && <p className="erp-note" data-testid="cert-duplicate-note">A leaving certificate was already issued to this student. A second (duplicate) copy needs the application and the FIR copy, and the principal’s approval.</p>}
      <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={onDone} data-testid="cert-apply-cancel">Cancel</button><button className="erp-btn" disabled={busy} data-testid="cert-apply-submit"><Send size={16} /> {busy ? "Sending…" : "Send for Approval"}</button></div>
    </form></Card>
  );
}

function CertList({ type }) {
  const api = useApi();
  const open = useOpenFile();
  const { data, error, reload } = useLoad(`/certificates?person_type=${type}`);
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState("");
  const [params] = useSearchParams();
  const [status, setStatus] = useState(params.get("status") || "");
  if (!data) return <Loading error={error} />;
  if (adding) return <ApplyForm type={type} kinds={data.kinds} onDone={() => { setAdding(false); reload(); }} />;
  const rows = data.applications.filter((a) => (!status || a.status === status) && `${a.person_name} ${a.person_ref} ${a.title} ${a.number}`.toLowerCase().includes(q.toLowerCase()));
  const decide = async (a, action) => {
    const comment = action === "reject" ? window.prompt(`Reason for rejecting ${a.title} for ${a.person_name}:`) : "";
    if (action === "reject" && !comment) return;
    const libraryDuesCleared = action === "approve" && a.kind === "leaving"
      ? window.confirm("Confirm that library and other school dues have been checked and cleared. The ERP also checks outstanding fees.")
      : false;
    if (action === "approve" && a.kind === "leaving" && !libraryDuesCleared) return;
    try { await api("post", `/certificates/${a.id}/decision`, { action, comment, library_dues_cleared: libraryDuesCleared }); toast.success(action === "approve" ? "Approved. The office can now issue the certificate." : "Rejected"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  const c = data.counts;
  return (
    <>
      <div className="erp-kpis four"><Kpi icon={FileText} label="Waiting for Approval" value={c.Pending} tone="orange" testid="cert-kpi-pending" /><Kpi icon={Check} label="Approved, Not Issued" value={c.Approved} tone="blue" testid="cert-kpi-approved" />
        <Kpi icon={Award} label="Issued" value={c.Issued} tone="teal" testid="cert-kpi-issued" /><Kpi icon={X} label="Rejected" value={c.Rejected} tone="pink" testid="cert-kpi-rejected" /></div>
      <div className="erp-filters"><div className="erp-search"><Search size={18} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search by ${type === "student" ? "student" : "staff"} name, number or certificate…`} data-testid="cert-search-input" /></div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} data-testid="cert-status-filter"><option value="">All Status</option>{Object.keys(c).map((s) => <option key={s}>{s}</option>)}</select>
        {data.can_apply && <button className="erp-btn" onClick={() => setAdding(true)} data-testid="cert-new-button"><FileText size={16} /> New Application</button>}</div>
      <Card className="flush" title={type === "student" ? "Certificate Record – Student Wise" : "Certificate Record – Teacher & Staff"} icon={Award} testid="cert-record-card">
        {rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="cert-table"><thead><tr><th>App. No.</th><th>Applied On</th><th>{type === "student" ? "Student" : "Staff Member"}</th><th>Certificate</th><th>Papers</th><th>Status</th><th>Certificate No.</th><th>Issued On</th><th>Actions</th></tr></thead>
          <tbody>{rows.map((a) => <tr key={a.id} data-testid={`cert-row-${a.app_no}`}>
            <td><b>{a.app_no}</b></td><td>{shortDate(a.created_at)}</td><td><b>{a.person_name}</b><br /><small>{a.person_ref} · {a.person_detail}</small></td>
            <td>{a.title}{a.copy_no > 1 && <><br /><small className="ct-dup">Duplicate copy {a.copy_no}</small></>}{a.purpose && <><br /><small>{a.purpose}</small></>}</td>
            <td><button className="erp-link" onClick={() => open(a.id, "application")} data-testid={`cert-file-application-${a.app_no}`}><Paperclip size={13} /> Application</button>{a.has_fir && <><br /><button className="erp-link" onClick={() => open(a.id, "fir")} data-testid={`cert-file-fir-${a.app_no}`}><Paperclip size={13} /> FIR copy</button></>}</td>
            <td><Badge>{a.status}</Badge>{a.decided_by && <><br /><small>by {a.decided_by}{a.comment && `: ${a.comment}`}</small></>}</td><td>{a.number || "—"}</td><td>{a.issued_at ? <>{when(a.issued_at)}<br /><small>by {a.issued_by}</small></> : "—"}</td>
            <td><div className="fw-row" style={{ justifyContent: "flex-start" }}>
              {data.can_decide && a.status === "Pending" && <><button className="erp-btn green sm" onClick={() => decide(a, "approve")} data-testid={`cert-approve-${a.app_no}`}><Check size={14} /> Approve</button><button className="erp-btn uc-off sm" onClick={() => decide(a, "reject")} data-testid={`cert-reject-${a.app_no}`}><X size={14} /> Reject</button></>}
              {data.can_issue && a.status === "Approved" && <Link className="erp-btn sm" to={printLink(a)} data-testid={`cert-issue-${a.app_no}`}><Printer size={14} /> Issue &amp; Print</Link>}
              {a.status === "Issued" && <Link className="erp-btn ghost sm" to={printLink(a)} data-testid={`cert-reprint-${a.app_no}`}><Printer size={14} /> Print again</Link>}
              {a.status === "Pending" && !data.can_decide && <small>Waiting for principal</small>}</div></td></tr>)}</tbody></table></div> : <Empty>No certificate applications yet.</Empty>}
      </Card>
    </>
  );
}

function CertificateDashboard() {
  const { data, error } = useLoad("/certificates?person_type=student");
  if (!data) return <Loading error={error} />;
  const summary = data.summary || {};
  const queue = (data.pending_queue || []).filter((item) => item.person_type === "student");
  const mix = Object.entries(summary.by_kind || {}).filter(([, count]) => count > 0).map(([name, value]) => ({ name, value }));
  const colors = ["#1683d8", "#22b8a7", "#f59e42", "#7546e8", "#ec4899", "#64748b", "#38bdf8"];
  return <div data-testid="cert-dashboard">
    <div className="erp-kpis four">
      <Kpi icon={FileText} label="Certificates Issued" value={summary.total_issued || 0} tone="blue" testid="cert-dash-total" />
      <Kpi icon={Check} label="Issued This Year" value={summary.issued_this_year || 0} tone="teal" testid="cert-dash-year" />
      <Kpi icon={Clock3} label="Pending Approval" value={summary.pending || 0} tone="orange" testid="cert-dash-pending" />
      <Kpi icon={LockKeyhole} label="Restricted Leaving Certificates" value={summary.restricted || 0} tone="pink" testid="cert-dash-restricted" />
    </div>
    <div className="erp-grid two">
      <Card title="Certificate Overview" icon={Award} testid="cert-dash-overview">
        {mix.length ? <div className="erp-dist">
          <div className="erp-donut"><ResponsiveContainer width="100%" height={220}><PieChart><Pie data={mix} dataKey="value" nameKey="name" innerRadius={58} outerRadius={92} paddingAngle={2}>{mix.map((item, i) => <Cell key={item.name} fill={colors[i % colors.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer><div className="erp-donut-center"><b>{summary.total_issued || 0}</b><span>Issued</span></div></div>
          <div className="erp-legend wrap">{mix.map((item, i) => <span key={item.name}><i style={{ background: colors[i % colors.length] }} />{item.name} <b>{item.value}</b></span>)}</div>
        </div> : <Empty>No certificates issued yet.</Empty>}
      </Card>
      <Card title="Pending Approval Queue" icon={Clock3} testid="cert-dash-queue" action={<Link className="erp-link" to="/erp/certificates?status=Pending">View all →</Link>}>
        {queue.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Certificate</th><th>Student</th><th>Applied</th><th>Status</th></tr></thead><tbody>
          {queue.map((item) => <tr key={item.id}><td>{item.title}</td><td>{item.person_name}<br /><small>{item.person_ref}</small></td><td>{shortDate(item.created_at)}</td><td><Badge>{item.status}</Badge></td></tr>)}
        </tbody></table></div> : <Empty>No student requests are waiting for approval.</Empty>}
      </Card>
    </div>
    <div className="erp-grid three">
      <Card title="Standard certificates" icon={FileText}><p>Issued from an approved application and saved in the student record.</p></Card>
      <Card title="Approval required" icon={ShieldCheck}><p>Principal or administrator approval is recorded before a certificate can be issued.</p></Card>
      <Card title="Leaving Certificate controls" icon={LockKeyhole}><p>Reason required, fee balance checked, library clearance confirmed, unique LC number, and duplicate copy needs FIR plus approval.</p></Card>
    </div>
  </div>;
}

export default function Certificates() {
  const [tab, setTab] = useState("dashboard");
  return (
    <div data-testid="erp-certificates">
      <PageHead icon={Award} title="Certificates" text="Review requests, approve controlled issues, and keep every certificate in the student's history." />
      <div className="erp-tabs" role="tablist">{[["dashboard", "Dashboard"], ["student", "Student Certificates"], ["staff", "Teacher & Staff Certificates"]].map(([k, label]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => setTab(k)} data-testid={`cert-tab-${k}`}>{label}</button>)}</div>
      {tab === "dashboard" ? <CertificateDashboard /> : <CertList key={tab} type={tab} />}
    </div>
  );
}

// ---------- Teacher & staff certificate paper ----------
const longDate = (iso) => (iso ? new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" }) : "________");
const TEXT = {
  experience: (p, x) => `This is to certify that ${p.name} (Employee ID ${p.employee_no}) has worked with School of Ethics, Kangaon as ${p.designation || "a staff member"}${p.department ? ` in the ${p.department} department` : ""} from ${longDate(p.joining_date)} to ${longDate(x.date)}. During this period, ${p.name}'s work, conduct and character were found to be ${x.conduct || "good"}. We wish them success in their future endeavours.`,
  relieving: (p, x) => `This is to certify that ${p.name} (Employee ID ${p.employee_no}), working as ${p.designation || "a staff member"}${p.department ? ` in the ${p.department} department` : ""} since ${longDate(p.joining_date)}, has been relieved from the services of School of Ethics, Kangaon with effect from ${longDate(x.date)}. All school property and records in their charge have been handed over and there are no dues pending against them.`,
  travel: (p, x) => `This is to certify that ${p.name} (Employee ID ${p.employee_no}) is ${p.designation || "a staff member"} of School of Ethics, Kangaon and travels from ${x.from || "________"} to ${x.to || "School of Ethics, Kangaon"}${x.purpose ? ` for ${x.purpose}` : ""}. This travelling pass is valid until ${longDate(x.date)}.`,
};

export function StaffCertificate() {
  const { id } = useParams();
  const api = useApi();
  const { data: a, error, reload } = useLoad(`/certificates/${id}`);
  const [x, setX] = useState({ date: todayIso(), conduct: "good", from: "", to: "", number: "" });
  if (!a) return <Loading error={error} />;
  if (a.person_type !== "staff" || !["Approved", "Issued"].includes(a.status)) return <Empty>This certificate can be printed only after the principal approves the application. <Link className="erp-link" to="/erp/certificates">Open Certificates</Link></Empty>;
  const bind = (k) => ({ value: x[k], onChange: (e) => setX({ ...x, [k]: e.target.value }), "data-testid": `staff-cert-${k}-input` });
  const issue = async () => {
    try { const done = await api("post", `/certificates/${id}/issue`, { number: x.number }); toast.success(`Recorded as issued (${done.number})`); reload(); setTimeout(() => window.print(), 500); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div data-testid="erp-staff-certificate">
      <p className="erp-crumbs no-print"><Link to="/erp/certificates">Certificates</Link> › {a.person_name} › {a.title}</p>
      <div className="no-print"><PageHead icon={Award} title={a.title} text="Check the details, then issue and print">
        {a.status === "Issued" ? <button className="erp-btn" onClick={() => window.print()} data-testid="staff-cert-print-button"><Printer size={16} /> Print again</button> : <button className="erp-btn" onClick={issue} data-testid="staff-cert-issue-button"><Printer size={16} /> Record as Issued &amp; Print</button>}</PageHead>
        <div className="erp-filters">{a.status !== "Issued" && <input placeholder="Certificate No. (automatic if blank)" {...bind("number")} />}<input type="date" title={a.kind === "travel" ? "Valid until" : a.kind === "relieving" ? "Relieved on" : "Worked until"} {...bind("date")} />
          {a.kind === "experience" && <input placeholder="Conduct (e.g. very good)" {...bind("conduct")} />}{a.kind === "travel" && <><input placeholder="Travelling from" {...bind("from")} /><input placeholder="Travelling to" {...bind("to")} /></>}</div></div>
      <section className="erp-receipt erp-cert erp-bonafide" data-testid="certificate-paper">
        <SchoolHead />
        <h3 className="erp-lc-title">{a.title.toUpperCase()}</h3>
        <div className="erp-bona-line"><b>Certificate No.: {a.number || x.number || "________"}</b><b>Date: {shortDate(a.issued_at || todayIso())}</b></div>
        <p className="erp-bona-text" data-testid="certificate-text">{TEXT[a.kind](a.person, { ...x, purpose: a.purpose })}</p>
        <footer><span>Clerk</span><span>Office Seal</span><span>Principal</span></footer>
      </section>
    </div>
  );
}

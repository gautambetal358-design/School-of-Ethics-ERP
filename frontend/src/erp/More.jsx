import { useState } from "react";
import { Link, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, CalendarDays, Download, FileSpreadsheet, FileText, GraduationCap, Printer } from "lucide-react";
import { toast } from "sonner";
import { errorText, money, shortDate, todayIso, useApi, useFileUrl, useLoad } from "@/erp/api";
import { Card, Empty, Field, Kpi, Loading, PageHead, SchoolHead } from "@/erp/ui";
import { rupeesInWords } from "@/erp/Receipt";

const child = (s) => (s.gender === "Female" ? "daughter" : s.gender === "Male" ? "son" : "child");
const cls = (s) => `${s.class_name} - ${s.section}`;
const dob = (s) => (s.dob ? shortDate(s.dob) : "");
const WHO = (s) => [["Student's Full Name", s.name], ["Father's Name", s.father_name], ["Mother's Name", s.mother_name], ["Admission / Register No.", s.admission_no]];
// Each certificate: [title, rows of the table, the line printed under the table, which letterhead it uses].
const CERTS = {
  leaving: ["School Leaving Certificate", (s, x) => [...WHO(s), ["Nationality", s.nationality], ["Mother Tongue", s.mother_tongue], ["Religion", s.religion], ["Caste / Category", [s.caste, s.caste_category].filter(Boolean).join(" / ")],
    ["Place of Birth", s.birth_place], ["Date of Birth", dob(s)], ["Aadhaar No.", s.aadhaar_no], ["PEN No.", s.pen_no], ["Previous School", s.previous_school], ["Date of Admission", shortDate(s.admission_date)], ["Class in which studying", cls(s)],
    ["Progress", x.progress], ["Conduct", x.conduct], ["Date of Leaving", x.leaving ? shortDate(x.leaving) : ""], ["Reason for Leaving", x.reason], ["Remarks", x.remarks]],
  () => "Certified that the above information is in accordance with the school register.", "leaving"],
  bonafide: ["Bonafide Certificate", (s, x) => [...WHO(s), ["Class and Division", cls(s)], ["Academic Year", x.year], ["Date of Birth", dob(s)], ["Place of Birth", s.birth_place], ["Caste / Category", [s.caste, s.caste_category].filter(Boolean).join(" / ")], ["Purpose", x.reason]],
    (s, x) => `Certified that ${s.name}, ${child(s)} of ${s.father_name || "________"}, is a bonafide student of this school for the academic year ${x.year}, as per the school register.`, "bonafide"],
  noc: ["No Objection Certificate", (s, x) => [...WHO(s), ["Class and Division", cls(s)], ["Academic Year", x.year], ["Date of Birth", dob(s)], ["No Objection For", x.reason || "Seeking admission to another institution"]],
    (s) => `Certified that the school has no objection to ${s.name}, ${child(s)} of ${s.father_name || "________"}, for the purpose stated above.`, "noc"],
  character: ["Character Certificate", (s, x) => [...WHO(s), ["Class and Division", cls(s)], ["Academic Year", x.year], ["Date of Birth", dob(s)], ["Conduct and Character", x.conduct]],
    (s) => `Certified that, to the best of my knowledge, ${s.name} bears a good moral character and conduct.`, "other"],
  dob: ["Date of Birth Certificate", (s) => [...WHO(s), ["Class and Division", cls(s)], ["Date of Birth", dob(s)], ["Place of Birth", s.birth_place], ["Aadhaar No.", s.aadhaar_no]],
    () => "Certified that the date of birth given above is as recorded in the admission register of this school.", "other"],
  migration: ["Migration Certificate", (s, x) => [...WHO(s), ["Last Class Studied", cls(s)], ["Academic Year", x.year], ["Date of Birth", dob(s)], ["Date of Leaving", x.leaving ? shortDate(x.leaving) : ""], ["Remarks", x.remarks]],
    (s) => `Certified that the school has no objection to ${s.name} migrating to another school or board.`, "other"],
  travel: ["Travelling Pass", (s, x) => [...WHO(s), ["Class and Division", cls(s)], ["Academic Year", x.year], ["Date of Birth", dob(s)], ["Residence", s.address], ["Travelling From – To", x.reason], ["Valid Until", x.leaving ? shortDate(x.leaving) : ""]],
    (s) => `Certified that ${s.name} is a bonafide student of this school and travels daily between home and school. This pass is issued for a travel concession.`, "other"],
};

const ORDINALS = ["", "First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth", "Ninth", "Tenth", "Eleventh", "Twelfth", "Thirteenth", "Fourteenth", "Fifteenth", "Sixteenth", "Seventeenth", "Eighteenth", "Nineteenth", "Twentieth",
  "Twenty First", "Twenty Second", "Twenty Third", "Twenty Fourth", "Twenty Fifth", "Twenty Sixth", "Twenty Seventh", "Twenty Eighth", "Twenty Ninth", "Thirtieth", "Thirty First"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const numericDate = (iso) => (iso ? iso.slice(0, 10).split("-").reverse().join("-") : "");
// "2019-08-17" -> "SEVENTEENTH AUGUST TWO THOUSAND NINETEEN"
export const dateInWords = (iso) => {
  const [y, m, d] = (iso || "").slice(0, 10).split("-").map(Number);
  return y && m && d ? `${ORDINALS[d]} ${MONTHS[m - 1]} ${rupeesInWords(y)}`.toUpperCase() : "";
};
const nameParts = (s) => {
  const parts = s.name.trim().split(/\s+/);
  const father = parts.length > 2 ? parts.slice(1, -1).join(" ") : (s.father_name || "").replace(/^(mr|shri|shree)\.?\s+/i, "").split(" ")[0];
  return { first: parts[0], surname: parts.length > 1 ? parts[parts.length - 1] : "", father };
};
const Cell = ({ label, value, wide, sub }) => <div className={wide ? "wide" : ""}><span>{label}{label && " : "}</span><b>{value || "———"}</b>{sub && <small>({sub})</small>}</div>;

function LeavingPaper({ s, x, head }) {
  const n = nameParts(s);
  return (
    <section className="erp-receipt erp-cert erp-lc-paper" data-testid="certificate-paper">
      {head}
      <h3 className="erp-lc-title">SCHOOL LEAVING CERTIFICATE{x.copy_no > 1 && <span className="ct-dup-mark" data-testid="certificate-duplicate-mark"> — DUPLICATE COPY</span>}</h3>
      <p className="erp-lc-sr">Sr. No. : <b>{x.number || "________"}</b></p>
      <div className="erp-lc" data-testid="certificate-table">
        <div className="row"><Cell label="Student SARAL ID / PEN" value={s.pen_no} wide /><Cell label="UID (Aadhaar No.)" value={s.aadhaar_no} /></div>
        <div className="row"><Cell label="General Register No." value={s.admission_no} wide /><Cell label="Medium" value={(s.medium || "English").toUpperCase()} /></div>
        <div className="row"><div className="tag"><span>Full Name of Pupil</span></div><Cell label="" value={n.surname.toUpperCase()} sub="Surname" /><Cell label="" value={n.first.toUpperCase()} sub="First Name" /><Cell label="" value={n.father.toUpperCase()} sub="Father's Name" /></div>
        <div className="row"><Cell label="Mother's Name" value={s.mother_name} /><Cell label="Mother Tongue" value={s.mother_tongue} /><Cell label="Nationality" value={s.nationality} /></div>
        <div className="row"><Cell label="Religion" value={s.religion} /><Cell label="Caste" value={s.caste} /><Cell label="Sub-Caste" value={x.subcaste || s.caste_category} /></div>
        <div className="row"><Cell label="Place of Birth (Village/Town)" value={s.birth_place} wide /><Cell label="Taluka" value={x.taluka} /></div>
        <div className="row"><Cell label="District" value={x.district} /><Cell label="State" value={x.state} /><Cell label="Country" value="India" /></div>
        <div className="row"><div><span>Date of Birth (Month &amp; Year according to Christian era) : </span><b>{numericDate(s.dob) || "———"}</b><span> (In words) : </span><b>{dateInWords(s.dob) || "———"}</b></div></div>
        <div className="row"><Cell label="Name of the previous School attended & Std" value={[s.previous_school, s.previous_class].filter(Boolean).join(" & ")} /></div>
        <div className="row"><Cell label="Date of Admission in Present School" value={numericDate(s.admission_date)} wide /><Cell label="Progress" value={x.progress} /><Cell label="Conduct" value={x.conduct} /></div>
        <div className="row"><Cell label="Date of Leaving School" value={numericDate(x.leaving)} /></div>
        <div className="row"><Cell label="Standard in which studying and since when (in words and figure)" value={[cls(s), x.since && `since ${x.since}`].filter(Boolean).join(" ")} /></div>
        <div className="row"><Cell label="Reason of leaving school" value={x.reason} /></div>
        <div className="row"><Cell label="Remark" value={x.remarks} /></div>
        <div className="row"><div><span>Certified that the above information is in accordance with the School General Register No. : </span><b>{s.admission_no}</b></div></div>
      </div>
      <footer className="erp-lc-foot"><span>Date : <b>{numericDate(todayIso())}</b></span><span>Class Teacher</span><span>Clerk</span><span>Principal</span></footer>
      <p className="erp-lc-note"><b>Note :</b> Any unauthorised change in this document will attract legal action against the concerned person.</p>
    </section>
  );
}

function BonafidePaper({ s, x, head }) {
  const girl = s.gender === "Female", boy = s.gender === "Male";
  return (
    <section className="erp-receipt erp-cert erp-bonafide" data-testid="certificate-paper">
      {head}
      <h3 className="erp-lc-title">BONAFIDE CERTIFICATE</h3>
      <div className="erp-bona-line"><b>Certificate No.: {x.number}</b><b>Date: {numericDate(todayIso()).replace(/-/g, "/")}</b></div>
      <p className="erp-bona-text" data-testid="certificate-text">
        This is to certify that <b>{girl ? "Miss. " : boy ? "Master. " : ""}{s.name}</b> is a bonafide student of this School studying in <b>{cls(s).toUpperCase()}</b> for the academic year {x.year}. {girl ? "Her" : boy ? "His" : "The"} date of birth according to the School Register is{" "}
        <b>{s.dob ? `${Number(s.dob.slice(8, 10))} ${MONTHS[Number(s.dob.slice(5, 7)) - 1].toUpperCase()} ${s.dob.slice(0, 4)}` : "________"}. (in words {dateInWords(s.dob) || "________"})</b><br />
        To the best of my knowledge and belief {girl ? "she" : boy ? "he" : "the student"} bears a good moral character.{x.reason ? ` This certificate is issued for ${x.reason}.` : ""}
      </p>
      <p className="erp-bona-facts" data-testid="certificate-table"><b>Caste: {[s.religion, s.caste].filter(Boolean).join("-").toUpperCase() || "———"}</b><b>Place of Birth: {s.birth_place || "———"}</b></p>
      <footer><span>Coordinator</span><span>Clerk</span><span>Principal</span></footer>
    </section>
  );
}

export function Certificate() {
  const { id } = useParams();
  const { data: s, error } = useLoad(`/students/${id}`);
  const [params] = useSearchParams();
  const appId = params.get("app") || "";
  const { data: app, error: appError, reload: reloadApp } = useLoad(appId ? `/certificates/${appId}` : "");
  const type = app?.kind || "bonafide";
  const api = useApi();
  const { data: settings } = useLoad("/settings");
  const [title, rowsOf, lineOf, head] = CERTS[type];
  const letterhead = useFileUrl(settings?.letterheads?.[head] || settings?.letterheads?.other);
  const [x, setX] = useState({ year: "", reason: "", leaving: todayIso(), progress: "Good", conduct: "Good", remarks: "", number: "", taluka: "", district: "", state: "Maharashtra", subcaste: "", since: "" });
  if (!appId) return <Empty>A certificate is issued from an approved application. Open <Link className="erp-link" to="/erp/certificates" data-testid="cert-go-to-module">Certificates</Link>, upload the written application and print it here after the principal approves.</Empty>;
  if (!s || !settings || !app) return <Loading error={error || appError} />;
  if (app.person_id !== id || !["Approved", "Issued"].includes(app.status)) return <Empty>This certificate can be printed only after the principal approves the application. <Link className="erp-link" to="/erp/certificates">Open Certificates</Link></Empty>;
  const issued = app.status === "Issued";
  const values = { ...x, year: x.year || settings.academic_year, number: app.number || x.number, copy_no: app.copy_no, reason: x.reason || app.purpose };
  const bind = (k) => ({ value: x[k], onChange: (e) => setX({ ...x, [k]: e.target.value }), "data-testid": `cert-${k}-input` });
  const has = (...types) => types.includes(type);
  const headEl = letterhead ? <img src={letterhead} alt="" className="erp-letterhead" data-testid="certificate-letterhead" /> : <SchoolHead />;
  const issue = async () => {
    try { const c = await api("post", `/certificates/${appId}/issue`, { number: x.number }); toast.success(`Recorded on the student's profile (${c.number})`); reloadApp(); setTimeout(() => window.print(), 500); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div data-testid="erp-certificate">
      <p className="erp-crumbs no-print"><Link to="/erp/certificates">Certificates</Link> › <Link to={`/erp/students/${id}`}>{s.name}</Link> › {title} ({app.app_no})</p>
      <div className="no-print"><PageHead icon={FileText} title={title} text={issued ? `Issued as ${app.number}. You can print it again.` : "Approved by the principal. Check the details, then issue and print."}>{issued ? <button className="erp-btn" onClick={() => window.print()} data-testid="cert-print-button"><Printer size={16} /> Print again</button> : <button className="erp-btn" onClick={issue} data-testid="cert-issue-button"><Printer size={16} /> Record as Issued &amp; Print</button>}</PageHead>
        <div className="erp-filters">
          {!issued && <input placeholder="Certificate No. (automatic if blank)" {...bind("number")} />}<input placeholder={`Academic year (${settings.academic_year})`} {...bind("year")} />
          {has("leaving", "noc", "bonafide", "travel") && <input placeholder={type === "leaving" ? "Reason for leaving" : type === "noc" ? "No objection for… (purpose)" : type === "travel" ? "Travelling from – to" : "Purpose (optional)"} {...bind("reason")} />}
          {has("leaving", "migration", "travel") && <input type="date" title={type === "travel" ? "Valid until" : "Date of leaving"} {...bind("leaving")} />}
          {type === "leaving" && <input placeholder="Progress" {...bind("progress")} />}
          {has("leaving", "character") && <input placeholder="Conduct" {...bind("conduct")} />}
          {has("leaving", "migration") && <input placeholder="Remarks" {...bind("remarks")} />}
          {type === "leaving" && <><input placeholder="Studying since (e.g. June 2026)" {...bind("since")} /><input placeholder="Sub-caste" {...bind("subcaste")} /><input placeholder="Taluka" {...bind("taluka")} /><input placeholder="District" {...bind("district")} /><input placeholder="State" {...bind("state")} /></>}
        </div></div>
      {type === "leaving" ? <LeavingPaper s={s} x={values} head={headEl} /> : type === "bonafide" ? <BonafidePaper s={s} x={values} head={headEl} /> : (
      <section className="erp-receipt erp-cert" data-testid="certificate-paper">
        {headEl}
        <h3>{title.toUpperCase()}</h3>
        <table className="erp-cert-table" data-testid="certificate-table">
          <thead><tr><th>Sr. No.</th><th>Particulars</th><th>Details</th></tr></thead>
          <tbody>
            <tr><td>1</td><td>Certificate No.</td><td>{values.number || "________"}</td></tr>
            <tr><td>2</td><td>Date of Issue</td><td>{shortDate(todayIso())}</td></tr>
            {rowsOf(s, values).map(([label, value], i) => <tr key={label}><td>{i + 3}</td><td>{label}</td><td>{value || "—"}</td></tr>)}
          </tbody>
        </table>
        <p className="erp-cert-text small" data-testid="certificate-text">{lineOf(s, values)}</p>
        <footer><span>Class Teacher</span><span>Clerk</span><span>Principal (seal)</span></footer>
      </section>)}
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

function ReportDownloads() {
  const { meta } = useOutletContext();
  const api = useApi();
  const { data: catalog } = useLoad("/reports/catalog");
  const [pick, setPick] = useState({ key: "students", class_name: "", section: "", date_from: "", date_to: "" });
  const [busy, setBusy] = useState("");
  if (!catalog) return null;
  const report = catalog.find((r) => r.key === pick.key);
  const groups = [...new Set(catalog.map((r) => r.group))];
  const uses = (name) => report.filters.split(",").includes(name);
  const set = (k) => (e) => setPick({ ...pick, [k]: e.target.value });
  const download = async (fmt) => {
    setBusy(fmt);
    try {
      const query = new URLSearchParams({ key: pick.key, fmt, ...(uses("class") ? { class_name: pick.class_name, section: pick.section } : {}), ...(uses("dates") ? { date_from: pick.date_from, date_to: pick.date_to } : {}) });
      const blob = await api("get", `/reports/export?${query}`, undefined, { responseType: "blob" });
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${report.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${todayIso()}.${fmt}`;
      link.click();
      URL.revokeObjectURL(link.href);
      toast.success(`${report.title} downloaded`);
    } catch { toast.error("Could not create the report. Please try again."); } finally { setBusy(""); }
  };
  return (
    <Card title="Download Reports – PDF and Excel" icon={Download} className="no-print" testid="report-downloads">
      <p className="erp-note" style={{ marginTop: 0 }}>Choose a module report, narrow it by class or dates where offered, then download it as a PDF or an Excel sheet.</p>
      <div className="erp-fields five">
        <Field label="Report"><select value={pick.key} onChange={set("key")} data-testid="report-key-select">{groups.map((g) => <optgroup key={g} label={g}>{catalog.filter((r) => r.group === g).map((r) => <option key={r.key} value={r.key}>{r.title}</option>)}</optgroup>)}</select></Field>
        {uses("class") && <><Field label="Class"><select value={pick.class_name} onChange={set("class_name")} data-testid="report-class-filter"><option value="">All Classes</option>{meta.classes.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Section"><select value={pick.section} onChange={set("section")} data-testid="report-section-filter"><option value="">All Sections</option>{meta.sections.map((c) => <option key={c}>{c}</option>)}</select></Field></>}
        {uses("dates") && <><Field label="From Date"><input type="date" value={pick.date_from} onChange={set("date_from")} data-testid="report-from-input" /></Field><Field label="To Date"><input type="date" value={pick.date_to} onChange={set("date_to")} data-testid="report-to-input" /></Field></>}
      </div>
      <div className="erp-formactions" style={{ justifyContent: "flex-start" }}>
        <button className="erp-btn" disabled={!!busy} onClick={() => download("pdf")} data-testid="report-download-pdf"><FileText size={16} /> {busy === "pdf" ? "Preparing…" : "Download PDF"}</button>
        <button className="erp-btn green" disabled={!!busy} onClick={() => download("xlsx")} data-testid="report-download-excel"><FileSpreadsheet size={16} /> {busy === "xlsx" ? "Preparing…" : "Download Excel"}</button>
      </div>
    </Card>
  );
}

export function Reports() {
  const { data, error } = useLoad("/reports");
  if (!data) return <Loading error={error} />;
  const { finance: f } = data;
  return (
    <div data-testid="erp-reports">
      <PageHead icon={BarChart3} title="Reports & Analytics" text="Financial, academic, attendance and operational summary"><button className="erp-btn ghost no-print" onClick={() => window.print()}><Printer size={16} /> Print</button></PageHead>
      <ReportDownloads />
      <div className="erp-kpis four">
        <Kpi icon={BarChart3} label="Fees Collected" value={money(f.collected)} tone="teal" testid="report-collected" /><Kpi icon={BarChart3} label="Expenses" value={money(f.expenses)} tone="orange" testid="report-expenses" />
        <Kpi icon={BarChart3} label="Net" value={money(f.collected - f.expenses)} tone="blue" testid="report-net" /><Kpi icon={BarChart3} label="Fees Outstanding" value={money(f.outstanding)} tone="pink" testid="report-outstanding" />
      </div>
      <Card title="Financial Report – by month" icon={BarChart3} testid="report-finance">
        {f.months.length ? <ResponsiveContainer width="100%" height={260}><BarChart data={f.months}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#dcebf8" /><XAxis dataKey="month" tick={{ fontSize: 11 }} /><YAxis tick={{ fontSize: 11 }} width={70} /><Tooltip formatter={(v) => money(v)} /><Legend />
          <Bar dataKey="collected" name="Fees collected" fill="#1583d8" radius={[5, 5, 0, 0]} /><Bar dataKey="expenses" name="Expenses" fill="#f59e42" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer> : <Empty>No payments or expenses yet.</Empty>}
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

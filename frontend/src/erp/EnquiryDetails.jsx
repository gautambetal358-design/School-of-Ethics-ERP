import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, CalendarDays, Check, CheckCircle2, FileText, History, Mail, MessageCircle, Phone, Settings, Star, Trash2, User, Users } from "lucide-react";
import { toast } from "sonner";
import { errorText, shortDate, useApi, useLoad } from "@/erp/api";
import { Card, Loading, PageHead } from "@/erp/ui";

const STEPS = [["New", "Enquiry Received"], ["Contacted", "Contacted"], ["Under Review", "Under Review"], ["Converted", "Accepted"], ["Rejected", "Rejected"]];
const LABEL = Object.fromEntries(STEPS);
const when = (iso) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const digits = (phone) => { const d = (phone || "").replace(/\D/g, ""); return d.length === 10 ? `91${d}` : d; };

export default function EnquiryDetails() {
  const { id } = useParams();
  const api = useApi();
  const navigate = useNavigate();
  const { can } = useOutletContext();
  const { data: e, error, reload } = useLoad(`/admissions/${id}`);
  if (!e) return <Loading error={error} />;
  const editable = can("admission:write") && !e.student_id;
  const timeline = [{ stage: "New", at: e.created_at, by: `from ${e.source.toLowerCase()}` }, ...e.history];
  const reached = Object.fromEntries(timeline.map((t) => [t.stage, t.at]));
  const position = STEPS.findIndex(([k]) => k === e.stage);
  const update = async (change) => {
    try { await api("patch", `/admissions/${id}`, { stage: e.stage, note: e.note, priority: e.priority, ...change }); toast.success("Enquiry updated"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  const info = (rows) => <dl className="en-info">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}</dl>;
  return (
    <div data-testid="erp-enquiry-details">
      <PageHead icon={FileText} title="Online Admission Enquiry – Details" text="View complete information about the admission enquiry"><Link className="erp-btn ghost" to="/erp/admissions" data-testid="enquiry-back-button"><ArrowLeft size={16} /> Back to Enquiries</Link></PageHead>
      <ol className="en-steps" data-testid="enquiry-steps">{STEPS.map(([k, label], i) => { const done = e.stage === "Rejected" ? k === "Rejected" || (reached[k] && k !== "Converted") : i <= position; return (
        <li key={k} className={`${done ? "done" : ""} ${k === e.stage ? "now" : ""} ${k === "Rejected" && e.stage === "Rejected" ? "bad" : ""}`}><i>{done && k !== e.stage ? <Check size={16} /> : i + 1}</i><b>{label}</b><small>{reached[k] && done ? `(${shortDate(reached[k])})` : ""}</small></li>); })}</ol>
      <div className="erp-kpis four">
        <div className="erp-kpi blue" data-testid="enquiry-id-card"><div className="erp-kpi-icon"><Mail size={22} /></div><div><span>Enquiry ID</span><b>{e.enquiry_no}</b></div></div>
        <div className="erp-kpi" data-testid="enquiry-date-card"><div className="erp-kpi-icon"><CalendarDays size={22} /></div><div><span>Enquiry Date</span><b style={{ fontSize: 17 }}>{when(e.created_at)}</b></div></div>
        <div className="erp-kpi teal" data-testid="enquiry-status-card"><div className="erp-kpi-icon"><CheckCircle2 size={22} /></div><div><span>Current Status</span>
          {editable ? <select value={e.stage} onChange={(ev) => update({ stage: ev.target.value })} data-testid="enquiry-status-select">{STEPS.filter(([k]) => k !== "Converted").map(([k, label]) => <option key={k} value={k}>{label}</option>)}</select> : <b>{LABEL[e.stage] || e.stage}</b>}</div></div>
        <div className={`erp-kpi ${e.priority === "High" ? "red" : e.priority === "Low" ? "blue" : "orange"}`} data-testid="enquiry-priority-card"><div className="erp-kpi-icon"><Star size={22} /></div><div><span>Priority</span>
          {editable ? <select value={e.priority} onChange={(ev) => update({ priority: ev.target.value })} data-testid="enquiry-priority-select">{["High", "Normal", "Low"].map((p) => <option key={p}>{p}</option>)}</select> : <b>{e.priority}</b>}</div></div>
      </div>
      {e.duplicate && <p className="erp-yearnote past" data-testid="enquiry-duplicate">A student named <b>{e.duplicate.name}</b> with this phone number already exists (admission no. {e.duplicate.admission_no}). <Link className="erp-link" to={`/erp/students/${e.duplicate.id}`}>Open that student</Link></p>}
      <div className="erp-grid two">
        <Card title="Student Information" icon={User} testid="enquiry-student-card">{info([["Name", e.student_name], ["Class Interested", e.programme], ["Class in ERP", e.suggested_class], [e.source === "Teacher App" ? "Collected By (Teacher)" : "Reference Name", e.reference_name], ["Village / Area", e.village], ["Previous School", e.previous_school]])}</Card>
        <Card title="Parent Information" icon={Users} testid="enquiry-parent-card">{info([["Parent / Guardian Name", e.name], ["Phone", e.phone], ["Email", e.email]])}
          <div className="en-contact"><b>Contact Options</b><span><Phone size={15} /> Phone <Check size={15} /></span><span><MessageCircle size={15} /> WhatsApp <Check size={15} /></span><span className={e.email ? "" : "off"}><Mail size={15} /> Email {e.email ? <Check size={15} /> : "—"}</span></div></Card>
      </div>
      <div className="erp-grid three">
        <Card title="Enquiry Details" icon={FileText} testid="enquiry-details-card">{info([["Class Interest", e.programme], ["Admission Type", "New Admission"], ["Enquiry Source", e.source], ["Follow-up Date", e.follow_up_date && shortDate(e.follow_up_date)], ["Message", e.message && `“${e.message}”`], ["Office Note", e.note]])}</Card>
        <Card title="Status Updates" icon={History} testid="enquiry-timeline-card"><ul className="en-timeline">{timeline.map((t, i) => <li key={i} className={t.stage === "Rejected" ? "bad" : ""}><small>{when(t.at)}</small><b>{LABEL[t.stage] || t.stage}</b>{t.by && <span>({i === 0 ? t.by : `by ${t.by}`})</span>}</li>)}
          {!["Converted", "Rejected"].includes(e.stage) && <li className="next"><small>—</small><b>{STEPS[position + 1][1]} (Pending)</b></li>}</ul></Card>
        <Card title="Actions" icon={Settings} testid="enquiry-actions-card"><div className="en-actions">
          <a className="erp-btn" href={`tel:${e.phone}`} data-testid="enquiry-call-button"><Phone size={16} /> Call Parent</a>
          {e.email ? <a className="erp-btn ghost" href={`mailto:${e.email}?subject=${encodeURIComponent("School of Ethics – Admission Enquiry " + e.enquiry_no)}`} data-testid="enquiry-email-button"><Mail size={16} /> Send Email</a> : <button className="erp-btn ghost" disabled><Mail size={16} /> No email given</button>}
          <a className="erp-btn ghost" href={`https://wa.me/${digits(e.phone)}?text=${encodeURIComponent(`Namaste ${e.name}, this is School of Ethics regarding your admission enquiry ${e.enquiry_no}.`)}`} target="_blank" rel="noreferrer" data-testid="enquiry-whatsapp-button"><MessageCircle size={16} /> Send WhatsApp</a>
          {e.student_id ? <Link className="erp-btn green" to={`/erp/students/${e.student_id}`} data-testid="enquiry-student-link"><CheckCircle2 size={16} /> Open Student</Link>
            : can("student:write") && e.stage !== "Rejected" && <button className="erp-btn green" onClick={() => navigate(`/erp/admissions?tab=add&enquiry=${e.id}`)} data-testid="enquiry-convert-button"><CheckCircle2 size={16} /> Convert to Student</button>}
          {editable && e.stage !== "Rejected" && <button className="erp-btn uc-off" onClick={() => window.confirm(`Mark enquiry ${e.enquiry_no} as rejected?`) && update({ stage: "Rejected" })} data-testid="enquiry-reject-button"><Trash2 size={16} /> Mark as Rejected</button>}
        </div></Card>
      </div>
    </div>
  );
}

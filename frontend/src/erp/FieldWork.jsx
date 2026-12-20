import { useState } from "react";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { useClerk } from "@clerk/react";
import { ArrowRight, BarChart3, BookOpen, ChevronRight, ClipboardCheck, Home, KeyRound, LogOut, Megaphone, MessageSquare, Send, Star, User, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { errorText, shortDate, todayIso, useApi, useLoad } from "@/erp/api";
import { BlobImg } from "@/erp/AppCommon";
import { InstallButton } from "@/erp/Install";
import { Badge, Card, Empty, Field, Kpi, Loading, PageHead } from "@/erp/ui";

const ICON = { "Visit Households": Home, "Share Brochure": BookOpen, "Collect Feedback": MessageSquare, "Register Interested Parents": UserPlus };

// ---------- Surveys ----------
function TakeSurvey({ survey, scale, onDone }) {
  const api = useApi();
  const [form, setForm] = useState({ respondent: "", mobile: "", village: "", comment: "", ratings: survey.questions.map(() => 0) });
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (form.ratings.some((r) => !r)) return toast.error("Answer every question");
    setBusy(true);
    try { await api("post", `/app/surveys/${survey.key}/responses`, form); toast.success("Survey response saved"); onDone(); } catch (err) { toast.error(errorText(err)); setBusy(false); }
  };
  return (
    <Card title={survey.title} icon={ClipboardCheck} testid="survey-form-card"><form onSubmit={submit} data-testid="survey-form">
      <div className="erp-fields three"><Field label="Parent / Person Name" required><input required minLength={2} value={form.respondent} onChange={(e) => setForm({ ...form, respondent: e.target.value })} data-testid="survey-respondent-input" /></Field>
        <Field label="Mobile Number"><input value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} data-testid="survey-mobile-input" /></Field>
        <Field label="Village / Area"><input value={form.village} onChange={(e) => setForm({ ...form, village: e.target.value })} data-testid="survey-village-input" /></Field></div>
      {survey.questions.map((q, i) => (
        <fieldset key={q} className="fw-q" data-testid={`survey-question-${i}`}><legend>{i + 1}. {q}</legend>
          <div>{scale.map((label, n) => <button type="button" key={label} className={form.ratings[i] === n + 1 ? "on" : ""} onClick={() => setForm({ ...form, ratings: form.ratings.map((r, x) => (x === i ? n + 1 : r)) })} data-testid={`survey-q${i}-rate-${n + 1}`}><Star size={15} /> {label}</button>)}</div></fieldset>))}
      <Field label="Comments" wide><textarea rows={2} maxLength={800} value={form.comment} onChange={(e) => setForm({ ...form, comment: e.target.value })} data-testid="survey-comment-input" /></Field>
      <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={onDone} data-testid="survey-cancel-button">Cancel</button><button className="erp-btn" disabled={busy} data-testid="survey-submit-button"><Send size={16} /> Submit Survey</button></div>
    </form></Card>
  );
}

function SurveyReport({ surveyKey, onBack }) {
  const { data, error } = useLoad(`/app/surveys/${surveyKey}/report`);
  if (!data) return <Loading error={error} />;
  return (
    <Card title={`${data.title} · ${data.all ? "All" : "My"} Responses`} icon={BarChart3} action={<button className="erp-btn ghost sm" onClick={onBack} data-testid="survey-report-back">Back</button>} testid="survey-report">
      {!data.count ? <Empty>No responses yet.</Empty> : (<>
        <p className="ap-state on">{data.count} response{data.count === 1 ? "" : "s"} · overall {data.overall} out of 5</p>
        <ul className="fw-bars">{data.questions.map((q) => <li key={q.text}><span>{q.text}</span><i><b style={{ width: `${q.average * 20}%` }} /></i><em>{q.average}</em></li>)}</ul>
        <div className="erp-table-wrap"><table className="erp-table" data-testid="survey-responses-table"><thead><tr><th>Date</th><th>Parent</th><th>Village</th>{data.all && <th>Collected By</th>}<th>Average</th><th>Comment</th></tr></thead>
          <tbody>{data.responses.map((r) => <tr key={r.id}><td>{shortDate(r.date)}</td><td>{r.respondent}</td><td>{r.village || "—"}</td>{data.all && <td>{r.by_name}</td>}<td>{(r.ratings.reduce((a, b) => a + b, 0) / r.ratings.length).toFixed(1)}</td><td style={{ whiteSpace: "normal" }}>{r.comment || "—"}</td></tr>)}</tbody></table></div></>)}
    </Card>
  );
}

function Surveys({ canWork }) {
  const { data, error, reload } = useLoad("/app/surveys");
  const [taking, setTaking] = useState("");
  const [report, setReport] = useState("");
  if (!data) return <Loading error={error} />;
  if (taking) return <TakeSurvey survey={data.surveys.find((s) => s.key === taking)} scale={data.scale} onDone={() => { setTaking(""); reload(); }} />;
  if (report) return <SurveyReport surveyKey={report} onBack={() => setReport("")} />;
  return (
    <Card title="Available Surveys" icon={ClipboardCheck} testid="surveys-card"><ul className="ap-list tall">{data.surveys.map((s) => (
      <li key={s.key} data-testid={`survey-${s.key}`}><span className="ap-ico blue"><ClipboardCheck size={18} /></span><div><b>{s.title}</b><p>{s.about}</p><p><em>{s.responses} {data.all ? "responses" : "collected by me"}</em></p></div>
        <small className="fw-row">{canWork && <button className="erp-btn sm" onClick={() => setTaking(s.key)} data-testid={`survey-take-${s.key}`}>Take Survey</button>}<button className="erp-btn ghost sm" onClick={() => setReport(s.key)} data-testid={`survey-report-${s.key}`}><BarChart3 size={14} /> {data.all ? "Report" : "My Responses"}</button></small></li>))}</ul></Card>
  );
}

// ---------- Mobilization ----------
function VisitForm({ activity, onDone }) {
  const api = useApi();
  const [form, setForm] = useState({ activity, date: todayIso(), area: "", households: 0, parents_met: 0, brochures: 0, feedback: "" });
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }), "data-testid": `visit-${key.replace("_", "-")}-input` });
  const submit = async (e) => {
    e.preventDefault();
    try { await api("post", "/app/visits", { ...form, households: Number(form.households) || 0, parents_met: Number(form.parents_met) || 0, brochures: Number(form.brochures) || 0 }); toast.success("Visit report saved"); onDone(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <Card title={`${activity} · Daily Visit Report`} icon={ICON[activity]} testid="visit-form-card"><form onSubmit={submit} data-testid="visit-form"><div className="erp-fields three">
      <Field label="Date" required><input type="date" required max={todayIso()} {...bind("date")} /></Field><Field label="Village / Area" required><input required minLength={2} {...bind("area")} /></Field><Field label="Households Visited"><input type="number" min={0} {...bind("households")} /></Field>
      <Field label="Parents Met"><input type="number" min={0} {...bind("parents_met")} /></Field><Field label="Brochures Shared"><input type="number" min={0} {...bind("brochures")} /></Field>
      <Field label="Parent Feedback / Notes" wide><textarea rows={3} maxLength={1000} {...bind("feedback")} /></Field></div>
      <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={onDone} data-testid="visit-cancel-button">Cancel</button><button className="erp-btn" data-testid="visit-submit-button">Save Report</button></div></form></Card>
  );
}

function Mobilization({ canWork }) {
  const navigate = useNavigate();
  const { data, error, reload } = useLoad("/app/visits");
  const [activity, setActivity] = useState("");
  if (!data) return <Loading error={error} />;
  if (activity) return <VisitForm activity={activity} onDone={() => { setActivity(""); reload(); }} />;
  return (<>
    <div className="fw-banner"><Megaphone size={34} /><div><b>School Admission Awareness Drive</b><span>Together for a brighter future</span></div></div>
    {canWork && <Card title="Campaign Activities" icon={Megaphone} testid="campaign-card"><ul className="ap-list">{data.activities.map((a) => { const Icon = ICON[a]; return (
      <li key={a} data-testid={`campaign-${a.split(" ")[0].toLowerCase()}`}><span className="ap-ico green"><Icon size={18} /></span><div><b>{a}</b></div>
        <small><button className="erp-btn sm" onClick={() => (a === "Register Interested Parents" ? navigate("/erp/enquiry") : setActivity(a))} data-testid={`campaign-start-${a.split(" ")[0].toLowerCase()}`}>Start</button></small></li>); })}</ul></Card>}
    <Card title={data.all ? "Visit Reports (all teachers)" : "My Visit Reports"} icon={BarChart3} className="flush" testid="visits-card">{data.visits.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="visits-table"><thead><tr><th>Date</th>{data.all && <th>Teacher</th>}<th>Activity</th><th>Area</th><th>Households</th><th>Parents</th><th>Brochures</th><th>Feedback</th></tr></thead>
      <tbody>{data.visits.map((v) => <tr key={v.id}><td>{shortDate(v.date)}</td>{data.all && <td>{v.name}</td>}<td>{v.activity}</td><td>{v.area}</td><td>{v.households}</td><td>{v.parents_met}</td><td>{v.brochures}</td><td style={{ whiteSpace: "normal", minWidth: 180 }}>{v.feedback || "—"}</td></tr>)}</tbody></table></div> : <Empty>No visit reports yet.</Empty>}</Card>
  </>);
}

function Report() {
  const { data, error } = useLoad("/app/mobilization-report");
  const enquiries = useLoad("/app/enquiries");
  if (!data || !enquiries.data) return <Loading error={error || enquiries.error} />;
  const t = data.totals;
  return (<>
    <div className="erp-kpis four"><Kpi icon={UserPlus} label="Enquiries Collected" value={t.enquiries} hint={`${t.converted} admitted`} testid="field-kpi-enquiries" /><Kpi icon={Home} label="Households Visited" value={t.households} tone="teal" hint={`${t.visits} visit reports`} testid="field-kpi-households" />
      <Kpi icon={Users} label="Parents Met" value={t.parents_met} tone="orange" testid="field-kpi-parents" /><Kpi icon={ClipboardCheck} label="Survey Responses" value={t.surveys} tone="blue" testid="field-kpi-surveys" /></div>
    <Card title="Teacher-wise Mobilization Report" icon={BarChart3} className="flush" testid="field-report-card">{data.teachers.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="field-report-table"><thead><tr><th>Teacher</th><th>Enquiries</th><th>Admitted</th><th>Visits</th><th>Households</th><th>Parents Met</th><th>Brochures</th><th>Surveys</th></tr></thead>
      <tbody>{data.teachers.map((p) => <tr key={p.user_id}><td><b>{p.name}</b></td><td>{p.enquiries}</td><td>{p.converted}</td><td>{p.visits}</td><td>{p.households}</td><td>{p.parents_met}</td><td>{p.brochures}</td><td>{p.surveys}</td></tr>)}</tbody></table></div> : <Empty>No field work has been recorded yet.</Empty>}</Card>
    <Card title="Enquiries Collected by Teachers" icon={UserPlus} className="flush" testid="field-enquiries-card"><EnquiryRows rows={enquiries.data.enquiries} all /></Card>
  </>);
}

const EnquiryRows = ({ rows, all }) => (rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="field-enquiries-table"><thead><tr><th>Enquiry No.</th><th>Date</th>{all && <th>Teacher</th>}<th>Student</th><th>Class</th><th>Village / Area</th><th>Follow-up</th><th>Status</th></tr></thead>
  <tbody>{rows.map((e) => <tr key={e.id}><td><b>{e.enquiry_no}</b></td><td>{shortDate(e.created_at)}</td>{all && <td>{e.reference_name}</td>}<td>{e.student_name}</td><td>{e.programme}</td><td>{e.village || "—"}</td><td>{e.follow_up_date ? shortDate(e.follow_up_date) : "—"}</td><td><Badge>{e.stage === "Converted" ? "Admitted" : e.stage}</Badge></td></tr>)}</tbody></table></div> : <Empty>No enquiries collected yet.</Empty>);

export default function FieldWork() {
  const { can } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const tabs = [["surveys", "Surveys"], ["mobilization", "Mobilization"], can("field:report") && ["report", "Teacher-wise Report"]].filter(Boolean);
  const tab = params.get("tab") || "surveys";
  return (
    <div data-testid="erp-field">
      <PageHead icon={Megaphone} title="Survey & Mobilization" text="Parent surveys, admission awareness drive and daily visit reports">{can("field:work") && <Link className="erp-btn" to="/erp/enquiry" data-testid="field-generate-enquiry"><UserPlus size={16} /> Generate Enquiry</Link>}</PageHead>
      <div className="erp-tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => setParams({ tab: k }, { replace: true })} data-testid={`field-tab-${k}`}>{label}</button>)}</div>
      {tab === "surveys" && <Surveys canWork={can("field:work")} />}
      {tab === "mobilization" && <Mobilization canWork={can("field:work")} />}
      {tab === "report" && can("field:report") && <Report />}
    </div>
  );
}

// ---------- Generate Admission Enquiry ----------
const BLANK = { student_name: "", parent_name: "", mobile: "", programme: "", village: "", previous_school: "", remarks: "", follow_up_date: "" };
export function GenerateEnquiry() {
  const api = useApi();
  const { data, error, reload } = useLoad("/app/enquiries");
  const [form, setForm] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} />;
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }), "data-testid": `enquiry-${key.replace(/_/g, "-")}-input` });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { const done = await api("post", "/app/enquiries", form); toast.success(`Enquiry ${done.enquiry_no} sent to the admissions office`); setForm(BLANK); reload(); } catch (err) { toast.error(errorText(err)); }
    setBusy(false);
  };
  return (
    <div className="ap-screen" data-testid="generate-enquiry">
      <PageHead icon={UserPlus} title="Generate Enquiry" text="Capture a new admission enquiry. Turn interest into admission!" />
      <Card><form onSubmit={submit} data-testid="field-enquiry-form"><div className="erp-fields">
        <Field label="Student Name" required><input required minLength={2} placeholder="Enter student name" {...bind("student_name")} /></Field>
        <Field label="Parent Name" required><input required minLength={2} placeholder="Enter parent name" {...bind("parent_name")} /></Field>
        <Field label="Mobile Number" required><input required inputMode="tel" pattern="[+0-9][0-9 \-]{8,16}" title="Enter a 10-digit mobile number" placeholder="Enter mobile number" {...bind("mobile")} /></Field>
        <Field label="Interested Class" required><select required {...bind("programme")}><option value="">Select Class</option>{data.classes.map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label="Village / Area"><input placeholder="Enter area" {...bind("village")} /></Field>
        <Field label="Previous School"><input placeholder="Enter previous school" {...bind("previous_school")} /></Field>
        <Field label="Follow-up Date"><input type="date" min={todayIso()} {...bind("follow_up_date")} /></Field>
        <Field label="Remarks (Optional)" wide><textarea rows={2} maxLength={800} placeholder="Any additional details…" {...bind("remarks")} /></Field></div>
        <button className="erp-btn ap-wide" disabled={busy} data-testid="field-enquiry-submit"><Send size={16} /> {busy ? "Sending…" : "Submit Enquiry"}</button></form></Card>
      <Card title="My Enquiries" icon={UserPlus} className="flush" testid="my-field-enquiries"><EnquiryRows rows={data.enquiries} /></Card>
    </div>
  );
}

// ---------- My Profile ----------
export function MyProfile() {
  const { signOut } = useClerk();
  const { data, error } = useLoad("/app/profile");
  if (!data) return <Loading error={error} />;
  const rows = [["Department", data.department], ["Contact", data.mobile], ["Email", data.email], ["Qualification", data.qualification], ["Date of Joining", data.joining_date && shortDate(data.joining_date)], ["Class Teacher Of", data.class_teacher_of], ["Subjects", data.subjects.join(", ")], ["Classes", data.assignments.map((a) => `${a.class_name}-${a.section} ${a.subject}`).join(", ")], ["Blood Group", data.blood_group], ["Address", data.address]];
  return (
    <div className="ap-screen" data-testid="my-profile">
      <PageHead icon={User} title="My Profile" text="Your details as saved by the school office" />
      <Card><div className="fw-me"><BlobImg path={data.has_photo ? "/app/my-photo" : ""} name={data.name} className="lg" /><h2 data-testid="profile-name">{data.name}</h2><p>{data.designation || data.role}{data.employee_no && ` - Emp. ID: ${data.employee_no}`}</p></div>
        <h4 className="fw-h"><User size={16} /> Personal Details</h4>
        {data.linked ? <dl className="st-info" data-testid="profile-details">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}</dl> : <p className="erp-note">Ask the administrator to add a Teachers &amp; Staff record with your email ({data.email}) to see your details and classes here.</p>}
        <ul className="ap-list fw-menu"><li><Link to="/set-password" data-testid="profile-change-password"><KeyRound size={18} /> Change Password <ChevronRight size={16} /></Link></li>
          <li><InstallButton className="erp-btn ghost" /></li>
          <li><button onClick={() => signOut({ redirectUrl: "/sign-in" })} data-testid="profile-logout"><LogOut size={18} /> Logout <ArrowRight size={16} /></button></li></ul>
      </Card>
    </div>
  );
}

import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { ArrowLeft, FileText, Upload, BookOpen, Briefcase, CalendarCheck, Camera, Check, CheckCircle2, Clock, Eye, GraduationCap, Info, List, Mail, MapPin, Pause, Pencil, Phone, Plus, RotateCcw, Save, Search, Trash2, User, UserPlus, Users, Zap } from "lucide-react";
import { toast } from "sonner";
import { errorText, money, shortDate, useApi, useLoad } from "@/erp/api";
import { Card, Empty, Field, Kpi, Loading, PageHead, ClassOptions } from "@/erp/ui";

const BLANK = { aadhaar_no: "", pan_no: "", name: "", employee_no: "", category: "Teaching", designation: "", department: "", gender: "", dob: "", blood_group: "", marital_status: "", mobile: "", email: "", qualification: "", specialization: "", experience_years: 0, salary: 0,
  joining_type: "Regular", joining_date: "", subjects: "", assignments: [], class_teacher_of: "", status: "Active", address: "", notes: "" };
const DEPARTMENTS = ["Mathematics", "Science", "English", "Marathi", "Hindi", "Social Studies", "Computer Science", "Physical Education", "Pre-Primary", "Office", "Accounts", "Library", "Transport"];
const age = (dob) => (dob ? Math.floor((Date.now() - new Date(dob).getTime()) / 31557600000) : null);
const initials = (name) => (name || "?").split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const PHOTO_OK = (file) => (["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= 2 * 1024 * 1024) || (toast.error("Use a JPG, PNG or WEBP photo up to 2 MB"), false);

function Face({ person, big }) {
  const api = useApi();
  const [url, setUrl] = useState("");
  useEffect(() => {
    let blobUrl = "";
    setUrl("");
    if (person.has_photo) api("get", `/staff/${person.id}/photo`, undefined, { responseType: "blob" }).then((blob) => { blobUrl = URL.createObjectURL(blob); setUrl(blobUrl); }).catch(() => {});
    return () => blobUrl && URL.revokeObjectURL(blobUrl);
  }, [api, person.id, person.has_photo, person.photo_version]);
  return <span className={`uc-avatar ${big ? "big tall" : ""}`}>{url ? <img src={url} alt={person.name} /> : initials(person.name)}</span>;
}

const DOCS = [["aadhaar", "Aadhaar Card"], ["qualification", "Qualification Documents"], ["experience", "Experience Certificate"], ["joining_letter", "Signed Joining Letter"], ["other", "Other Documents"]];
const DOC_OK = (file) => (["application/pdf", "image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= 8 * 1024 * 1024) || (toast.error("Use a PDF or a JPG, PNG or WEBP image up to 8 MB"), false);
const sendDoc = (api, staffId, kind, file) => { const fd = new FormData(); fd.append("kind", kind); fd.append("file", file); return api("post", `/staff/${staffId}/documents`, fd); };

// Documents of one teacher / staff member (administrators only): upload, open, remove.
function StaffDocs({ staffId }) {
  const api = useApi();
  const { data, error, reload } = useLoad(`/staff/${staffId}/documents`);
  const [busy, setBusy] = useState("");
  if (!data) return <Loading error={error} />;
  const upload = (kind) => async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file || !DOC_OK(file)) return;
    setBusy(kind);
    try { await sendDoc(api, staffId, kind, file); toast.success("Document uploaded"); reload(); } catch (err) { toast.error(errorText(err)); } finally { setBusy(""); }
  };
  const open = async (f) => { try { window.open(URL.createObjectURL(await api("get", `/staff-documents/${f.id}`, undefined, { responseType: "blob" })), "_blank"); } catch (err) { toast.error(errorText(err)); } };
  const remove = async (f) => {
    if (!window.confirm(`Remove ${f.original_filename}?`)) return;
    try { await api("delete", `/staff-documents/${f.id}`); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <ul className="st-docs" data-testid="staff-documents">{DOCS.map(([kind, label]) => { const files = data.files.filter((f) => f.kind === kind); return (
      <li key={kind} data-testid={`staff-doc-row-${kind}`}><div><b>{label}</b>
        {files.length ? files.map((f) => <span key={f.id}><button type="button" className="erp-link" onClick={() => open(f)} data-testid={`staff-doc-open-${f.id}`}>{f.original_filename}</button> · {shortDate(f.created_at)}
          <button type="button" className="erp-icon danger" onClick={() => remove(f)} aria-label="Remove document" data-testid={`staff-doc-delete-${f.id}`}><Trash2 size={14} /></button></span>) : <span className="none">Not uploaded</span>}</div>
        <label className="erp-btn ghost sm"><Upload size={14} /> {busy === kind ? "Uploading…" : files.length ? "Add another" : "Upload"}<input type="file" hidden disabled={busy === kind} accept="application/pdf,image/jpeg,image/png,image/webp" onChange={upload(kind)} data-testid={`staff-doc-input-${kind}`} /></label></li>); })}</ul>
  );
}

// ---------- Add / edit teacher or staff ----------
export function StaffForm() {
  const { id } = useParams();
  const api = useApi();
  const navigate = useNavigate();
  const { meta } = useOutletContext();
  const { data, error } = useLoad("/staff");
  const [form, setForm] = useState(null);
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState("");
  const [saving, setSaving] = useState(false);
  const [docs, setDocs] = useState({});
  const person = data && id ? data.staff.find((p) => p.id === id) : null;
  useEffect(() => { if (data && !form) setForm(person ? { ...BLANK, ...person, subjects: person.subjects.join(", ") } : BLANK); }, [data, form, person]);
  useEffect(() => { if (!photo) return setPreview(""); const u = URL.createObjectURL(photo); setPreview(u); return () => URL.revokeObjectURL(u); }, [photo]);
  if (!data || !form) return <Loading error={error} />;
  if (id && !person) return <Empty>This staff member was not found.</Empty>;
  const bind = (key) => ({ value: form[key] ?? "", onChange: (e) => setForm({ ...form, [key]: e.target.value }), "data-testid": `staff-${key.replace(/_/g, "-")}-input` });
  const setRow = (i, key, value) => setForm({ ...form, assignments: form.assignments.map((a, n) => (n === i ? { ...a, [key]: value } : a)) });
  const classSections = meta.classes.flatMap((c) => meta.sections.map((s) => `${c} - ${s}`));
  const save = async (status) => {
    setSaving(true);
    const { has_photo, photo_version, id: _id, is_deleted, created_at, ...rest } = form;
    const body = { ...rest, status, experience_years: Number(form.experience_years) || 0, salary: Number(form.salary) || 0, subjects: form.subjects.split(",").map((s) => s.trim()).filter(Boolean) };
    try {
      const saved = await (id ? api("put", `/staff/${id}`, body) : api("post", "/staff", body));
      if (photo) { const fd = new FormData(); fd.append("file", photo); await api("post", `/staff/${saved.id}/photo`, fd).catch(() => toast.warning("Saved, but the photo could not be uploaded.")); }
      const failed = [];
      for (const [kind, file] of Object.entries(docs)) { if (file) await sendDoc(api, saved.id, kind, file).catch((err) => failed.push(`${file.name}: ${errorText(err)}`)); }
      if (failed.length) toast.error(`Saved, but these documents could not be uploaded — ${failed.join("; ")}`, { duration: 9000 });
      else toast.success(status === "Draft" ? "Saved as draft" : id ? "Staff member updated" : "Staff member added");
      navigate("/erp/staff");
    } catch (err) { toast.error(errorText(err)); setSaving(false); }
  };
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(form.status === "Draft" ? "Active" : form.status); }} data-testid="erp-staff-form">
      <PageHead icon={UserPlus} title={id ? "Edit Teacher / Staff" : "Add New Teacher / Staff"} text="Register a teacher or staff member in School of Ethics"><Link className="erp-btn ghost" to="/erp/staff" data-testid="staff-view-all"><List size={16} /> View All Staff</Link></PageHead>
      <div className="erp-grid st-form">
        <div>
          <Card className="panel" title="Basic Information" icon={User}>
            <div className="uc-photo"><span className="uc-avatar big tall">{preview ? <img src={preview} alt="" /> : person ? <Face person={person} big /> : <User size={38} />}</span>
              <label className="erp-btn ghost"><Camera size={15} /> Upload Photo<input type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files[0]; if (f && PHOTO_OK(f)) setPhoto(f); e.target.value = ""; }} data-testid="staff-photo-input" /></label><small>JPG, PNG (Max 2MB)</small></div>
            <div className="erp-fields three">
              <Field label="Full Name" required><input required minLength={2} {...bind("name")} /></Field>
              <Field label="Employee ID"><input {...bind("employee_no")} placeholder="Leave blank to generate" /></Field>
              <Field label="Designation"><input {...bind("designation")} placeholder="e.g. Mathematics Teacher" /></Field>
              <Field label="Department"><input list="staff-departments" {...bind("department")} /><datalist id="staff-departments">{DEPARTMENTS.map((d) => <option key={d} value={d} />)}</datalist></Field>
              <Field label="Gender"><select {...bind("gender")}><option value="">Select</option><option>Female</option><option>Male</option><option>Other</option></select></Field>
              <Field label="Date of Joining"><input type="date" {...bind("joining_date")} /></Field>
              <Field label="Date of Birth"><input type="date" {...bind("dob")} /></Field>
              <Field label="Blood Group"><select {...bind("blood_group")}><option value="">Select</option>{["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"].map((b) => <option key={b}>{b}</option>)}</select></Field>
              <Field label="Marital Status"><select {...bind("marital_status")}><option value="">Select</option><option>Single</option><option>Married</option><option>Other</option></select></Field>
              <Field label="Mobile Number" required><input required minLength={5} {...bind("mobile")} placeholder="+91" /></Field>
              <Field label="Email Address"><input type="email" {...bind("email")} /></Field>
              <Field label="Type" required><select {...bind("category")}><option>Teaching</option><option>Non-Teaching</option></select></Field>
            </div>
          </Card>
          <Card className="panel" title="Employment Details" icon={Briefcase}>
            <div className="erp-fields three">
              <Field label="Experience (Years)"><input type="number" min={0} max={60} step="0.5" {...bind("experience_years")} /></Field>
              <Field label="Qualification"><input {...bind("qualification")} placeholder="e.g. M.Sc., B.Ed." /></Field>
              <Field label="Specialization"><input {...bind("specialization")} /></Field>
              <Field label="Salary (per Month) ₹"><input type="number" min={0} {...bind("salary")} /></Field>
              <Field label="Aadhaar Card No."><input inputMode="numeric" maxLength={14} placeholder="12 digits" {...bind("aadhaar_no")} data-testid="staff-aadhaar-input" /></Field>
              <Field label="PAN Card No."><input maxLength={10} placeholder="ABCDE1234F" style={{ textTransform: "uppercase" }} {...bind("pan_no")} data-testid="staff-pan-input" /></Field>
              <Field label="Joining Type"><select {...bind("joining_type")}>{["Regular", "Contract", "Part Time", "Probation", "Visiting"].map((t) => <option key={t}>{t}</option>)}</select></Field>
              <Field label="Status"><select {...bind("status")}><option>Active</option><option>On Leave</option><option>Inactive</option>{form.status === "Draft" && <option>Draft</option>}</select></Field>
            </div>
          </Card>
          <Card className="panel" title="Subjects & Classes" icon={GraduationCap}>
            <div className="erp-fields">
              <Field label="Subjects (separate with commas)"><input {...bind("subjects")} placeholder="e.g. Mathematics, Science" /></Field>
              <Field label="Class Teacher Of"><select {...bind("class_teacher_of")}><option value="">Not a class teacher</option>{classSections.map((c) => <option key={c}>{c}</option>)}</select></Field>
            </div>
            <b className="uc-sub">Class Assignments</b>
            {form.assignments.map((a, i) => (
              <div className="erp-assign" key={i}>
                <select value={a.class_name} onChange={(e) => setRow(i, "class_name", e.target.value)} data-testid={`staff-assign-class-${i}`}><ClassOptions meta={meta} /></select>
                <select value={a.section} onChange={(e) => setRow(i, "section", e.target.value)} data-testid={`staff-assign-section-${i}`}>{meta.sections.map((s) => <option key={s}>{s}</option>)}</select>
                <input required minLength={2} value={a.subject} onChange={(e) => setRow(i, "subject", e.target.value)} placeholder="Subject" data-testid={`staff-assign-subject-${i}`} />
                <button type="button" className="erp-icon danger" onClick={() => setForm({ ...form, assignments: form.assignments.filter((_, n) => n !== i) })} data-testid={`staff-assign-remove-${i}`}><Trash2 size={15} /></button>
              </div>))}
            <button type="button" className="erp-btn ghost" onClick={() => setForm({ ...form, assignments: [...form.assignments, { class_name: "Class 1", section: "A", subject: "" }] })} data-testid="staff-assign-add"><Plus size={15} /> Add class assignment</button>
            <p className="erp-note">A teacher who signs in with the email above can mark attendance and marks only for these classes.</p>
          </Card>
          <Card className="panel" title="Documents" icon={FileText} testid="staff-form-documents">
            <div className="erp-fields">{DOCS.map(([kind, label]) => <Field key={kind} label={`Upload ${label}`}><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp"
              onChange={(e) => { const f = e.target.files[0]; if (f && !DOC_OK(f)) { e.target.value = ""; return; } setDocs({ ...docs, [kind]: f }); }} data-testid={`staff-form-doc-${kind}`} /></Field>)}</div>
            <p className="erp-note">PDF or photo, up to 8 MB each. They are uploaded when you save{id ? "; documents already uploaded stay and can be opened or removed from the Documents tab of the profile" : ""}.</p>
          </Card>
        </div>
        <div>
          <Card className="panel" title="Quick Info" icon={Info} testid="staff-quick-info"><dl className="erp-dl" style={{ marginTop: 0 }}>{[["Department", form.department], ["Designation", form.designation], ["Status", form.status], ["Joining Date", form.joining_date && shortDate(form.joining_date)]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}</dl></Card>
          <Card className="panel" title="Address" icon={MapPin}><Field label="Address"><textarea rows={3} maxLength={400} {...bind("address")} /></Field></Card>
          <Card className="panel" title="Additional Information" icon={BookOpen}><Field label="Notes"><textarea rows={4} maxLength={600} {...bind("notes")} /></Field></Card>
        </div>
      </div>
      <div className="erp-formactions st-bar"><button type="button" className="erp-btn ghost" onClick={(e) => { setForm(person ? { ...BLANK, ...person, subjects: person.subjects.join(", ") } : BLANK); setPhoto(null); setDocs({}); e.currentTarget.form.querySelectorAll('input[type="file"]').forEach((i) => { i.value = ""; }); }} data-testid="staff-reset-button"><RotateCcw size={16} /> Reset Form</button>
        <span style={{ flex: 1 }} /><button type="button" className="erp-btn ghost" disabled={saving} onClick={() => (form.name.trim().length < 2 || form.mobile.trim().length < 5 ? toast.error("Name and mobile number are needed even for a draft") : save("Draft"))} data-testid="staff-draft-button"><Save size={16} /> Save as Draft</button>
        <button className="erp-btn" disabled={saving} data-testid="staff-save-button"><Check size={16} /> {saving ? "Saving…" : "Save Teacher"}</button></div>
    </form>
  );
}

// ---------- Details panel ----------
function Details({ p, editable }) {
  const [tab, setTab] = useState("personal");
  const TABS = [["personal", "Personal Info", User], ["experience", "Experience", Briefcase], ["subjects", "Subjects", BookOpen], ["classes", "Classes", Users], ...(editable ? [["documents", "Documents", FileText]] : [])];
  const rows = { personal: [["Full Name", p.name], ["Date of Birth", p.dob ? `${shortDate(p.dob)} (Age: ${age(p.dob)})` : ""], ["Employee ID", p.employee_no], ["Gender", p.gender], ["Department", p.department], ["Qualification", p.qualification], ["Designation", p.designation], ["Blood Group", p.blood_group], ["Date of Joining", p.joining_date && shortDate(p.joining_date)], ["Marital Status", p.marital_status], ...(p.aadhaar_no !== undefined ? [["Aadhaar Card No.", p.aadhaar_no], ["PAN Card No.", p.pan_no]] : [])],
    experience: [["Experience", p.experience_years ? `${p.experience_years} Years` : ""], ["Specialization", p.specialization], ["Joining Type", p.joining_type], ["Type", p.category], ...(p.salary !== undefined ? [["Salary (per Month)", p.salary ? money(p.salary) : ""]] : []), ["Notes", p.notes]] };
  return (
    <div data-testid="staff-details">
      <Card>
        <div className="st-head"><Face person={p} big />
          <div><h3>{p.name} <span className={`erp-badge ${p.status === "Active" ? "active" : p.status === "On Leave" ? "on-hold" : "inactive"}`}>{p.status}</span></h3><p>{[p.designation, p.department].filter(Boolean).join(" – ") || p.category}</p>
            <ul><li><Mail size={15} /> {p.email || "—"}</li><li><Phone size={15} /> {p.mobile}</li><li><MapPin size={15} /> {p.address || "—"}</li></ul></div>
          {editable && <Link className="erp-btn ghost" to={`/erp/staff/${p.id}/edit`} data-testid="staff-edit-profile"><Pencil size={15} /> Edit Profile</Link>}</div>
        <div className="erp-tabs small" role="tablist">{TABS.map(([k, label, Icon]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => setTab(k)} data-testid={`staff-tab-${k}`}><Icon size={14} /> {label}</button>)}</div>
        {rows[tab] && <dl className="st-info">{rows[tab].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}</dl>}
        {tab === "documents" && editable && <StaffDocs key={p.id} staffId={p.id} />}
        {tab === "subjects" && (p.subjects.length ? <div className="erp-chips big">{p.subjects.map((s) => <span key={s}>{s}</span>)}</div> : <Empty>No subjects added.</Empty>)}
        {tab === "classes" && (p.assignments.length || p.class_teacher_of ? <div className="erp-chips big">{p.class_teacher_of && <span><b>Class teacher:</b> {p.class_teacher_of}</span>}{p.assignments.map((a, i) => <span key={i}>{a.class_name}-{a.section}: {a.subject}</span>)}</div> : <Empty>No classes assigned.</Empty>)}
      </Card>
      <div className="erp-grid two">
        <Card title="Assigned Classes" icon={GraduationCap} testid="staff-assigned">{p.assignments.length || p.class_teacher_of ? <div className="erp-chips big">{[...new Set([p.class_teacher_of.replace(" - ", "-"), ...p.assignments.map((a) => `${a.class_name}-${a.section}`)].filter(Boolean))].map((c) => <span key={c}>{c}</span>)}</div> : <Empty>None yet.</Empty>}</Card>
        <Card title="Quick Actions" icon={Zap} testid="staff-quick-actions"><div className="st-actions">
          <Link className="erp-btn ghost" to="/erp/staff-attendance"><CalendarCheck size={15} /> View Attendance</Link><Link className="erp-btn ghost" to="/erp/timetable"><Clock size={15} /> View Timetable</Link>
          <Link className="erp-btn ghost" to="/erp/reports"><Briefcase size={15} /> Generate Report</Link>{p.email ? <a className="erp-btn ghost" href={`mailto:${p.email}`}><Mail size={15} /> Send Message</a> : <a className="erp-btn ghost" href={`tel:${p.mobile}`}><Phone size={15} /> Call</a>}</div></Card>
      </div>
    </div>
  );
}

// ---------- Teacher Staff Management ----------
export default function Staff() {
  const { can } = useOutletContext();
  const api = useApi();
  const { data, error, reload } = useLoad("/staff");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [picked, setPicked] = useState("");
  if (!data) return <Loading error={error} />;
  const editable = can("staffmember:write");
  const remove = async (p) => {
    if (!window.confirm(`Remove ${p.name} from the staff list? Their login in User Control is deleted too.`)) return;
    try { await api("delete", `/staff/${p.id}`); toast.success("Staff member and their login removed"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  const rows = data.staff.filter((p) => (!status || p.status === status) && `${p.name} ${p.employee_no} ${p.designation} ${p.department} ${p.subjects.join(" ")}`.toLowerCase().includes(query.toLowerCase()));
  const current = data.staff.find((p) => p.id === picked) || rows[0];
  return (
    <div data-testid="erp-staff">
      <PageHead icon={Users} title="Teacher Staff Management" text="Manage teacher and staff information, assignments and classes">
        {editable && <Link className="erp-btn" to="/erp/staff/new" data-testid="add-staff-button"><Plus size={16} /> Add New Teacher</Link>}</PageHead>
      <div className="erp-kpis four">
        <Kpi icon={Users} label="Total Teachers & Staff" value={data.stats.total} tone="blue" testid="staff-kpi-total" /><Kpi icon={CheckCircle2} label="Active" value={data.stats.active} tone="teal" testid="staff-kpi-active" />
        <Kpi icon={Pause} label="On Leave" value={data.stats.on_leave} tone="orange" testid="staff-kpi-leave" /><Kpi icon={GraduationCap} label="Departments" value={data.stats.departments} testid="staff-kpi-departments" />
      </div>
      {!editable && <p className="erp-note">Only an administrator can add or change staff records.</p>}
      <div className="erp-grid st">
        <Card className="flush" title="Teachers List" icon={Users} testid="staff-table-card">
          <div className="erp-filters st-filters"><div className="erp-search"><Search size={18} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search teachers…" data-testid="staff-search-input" /></div>
            <select value={status} onChange={(e) => setStatus(e.target.value)} data-testid="staff-status-filter"><option value="">Filter: All</option>{["Active", "On Leave", "Inactive", "Draft"].map((s) => <option key={s}>{s}</option>)}</select></div>
          {rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="staff-table"><thead><tr><th>Photo</th><th>Name</th><th>Department</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id} className={current && p.id === current.id ? "picked" : ""} onClick={() => setPicked(p.id)} data-testid={`staff-row-${p.employee_no}`}>
                <td><Face person={p} /></td><td><b>{p.name}</b><small style={{ display: "block", color: "#5d7389" }}>{p.designation || p.category}</small></td>
                <td>{p.department ? <span className="uc-role">{p.department}</span> : "—"}</td><td><span className={`uc-dot ${p.status === "Active" ? "on" : ""}`}>{p.status}</span></td>
                <td className="erp-actions" onClick={(e) => e.stopPropagation()}><button title="View" onClick={() => setPicked(p.id)} data-testid={`staff-view-${p.employee_no}`}><Eye size={16} /></button>
                  {editable && <Link title="Edit" to={`/erp/staff/${p.id}/edit`} data-testid={`staff-edit-${p.employee_no}`}><Pencil size={16} /></Link>}
                  {can("staffmember:delete") && <button title="Remove" className="danger" onClick={() => remove(p)} data-testid={`staff-delete-${p.employee_no}`}><Trash2 size={16} /></button>}</td>
              </tr>))}</tbody></table></div> : <Empty>{data.staff.length ? "No staff match this search." : "No teachers or staff added yet."}</Empty>}
          <p className="uc-count">Showing {rows.length} of {data.stats.total} teachers and staff</p>
        </Card>
        {current ? <Details key={current.id} p={current} editable={editable} /> : <Card><Empty>Choose a teacher from the list.</Empty></Card>}
      </div>
    </div>
  );
}

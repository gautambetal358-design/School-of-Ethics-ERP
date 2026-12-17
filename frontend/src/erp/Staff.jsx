import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { BookOpen, Briefcase, Pencil, Phone, Plus, Trash2, UserPlus, Users, X } from "lucide-react";
import { toast } from "sonner";
import { errorText, useApi, useLoad } from "@/erp/api";
import { Badge, Card, Empty, Field, Kpi, Loading, PageHead, Photo } from "@/erp/ui";

const BLANK = { name: "", employee_no: "", category: "Teaching", designation: "", mobile: "", email: "", qualification: "", joining_date: "", subjects: "", assignments: [], class_teacher_of: "", status: "Active", address: "" };

function StaffDialog({ person, onClose, onSaved }) {
  const { meta } = useOutletContext();
  const api = useApi();
  const [form, setForm] = useState(person ? { ...BLANK, ...person, subjects: person.subjects.join(", ") } : BLANK);
  const [saving, setSaving] = useState(false);
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }), "data-testid": `staff-${key.replace(/_/g, "-")}-input` });
  const setRow = (i, key, value) => setForm({ ...form, assignments: form.assignments.map((a, n) => (n === i ? { ...a, [key]: value } : a)) });
  const classSections = meta.classes.flatMap((c) => meta.sections.map((s) => `${c} - ${s}`));
  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    const body = { ...form, subjects: form.subjects.split(",").map((s) => s.trim()).filter(Boolean) };
    try {
      await (person ? api("put", `/staff/${person.id}`, body) : api("post", "/staff", body));
      toast.success(person ? "Staff member updated" : "Staff member added");
      onSaved();
    } catch (err) { toast.error(errorText(err)); setSaving(false); }
  };
  return (
    <div className="erp-modal" data-testid="staff-dialog">
      <form className="wide" onSubmit={submit}>
        <header><h2>{person ? "Edit Staff Member" : "Add Staff Member"}</h2><button type="button" className="erp-icon" onClick={onClose} data-testid="staff-dialog-close"><X size={18} /></button></header>
        <h3>Profile</h3>
        <div className="erp-fields">
          <Field label="Full Name" required><input required minLength={2} {...bind("name")} /></Field>
          <Field label="Employee No."><input {...bind("employee_no")} placeholder="Leave blank to generate" /></Field>
          <Field label="Type" required><select {...bind("category")}><option>Teaching</option><option>Non-Teaching</option></select></Field>
          <Field label="Designation"><input {...bind("designation")} placeholder="e.g. Primary Teacher, Clerk" /></Field>
          <Field label="Mobile Number" required><input required minLength={5} {...bind("mobile")} placeholder="+91" /></Field>
          <Field label="Email"><input type="email" {...bind("email")} /></Field>
          <Field label="Qualification"><input {...bind("qualification")} placeholder="e.g. B.Sc., B.Ed." /></Field>
          <Field label="Joining Date"><input type="date" {...bind("joining_date")} /></Field>
          <Field label="Status"><select {...bind("status")}><option>Active</option><option>On Leave</option><option>Inactive</option></select></Field>
          <Field label="Class Teacher Of"><select {...bind("class_teacher_of")}><option value="">Not a class teacher</option>{classSections.map((c) => <option key={c}>{c}</option>)}</select></Field>
          <Field label="Address" wide><input {...bind("address")} /></Field>
          <Field label="Subjects (separate with commas)" wide><input {...bind("subjects")} placeholder="e.g. Mathematics, Science" /></Field>
        </div>
        <h3>Class Assignments</h3>
        {form.assignments.map((a, i) => (
          <div className="erp-assign" key={i}>
            <select value={a.class_name} onChange={(e) => setRow(i, "class_name", e.target.value)} data-testid={`staff-assign-class-${i}`}>{meta.classes.map((c) => <option key={c}>{c}</option>)}</select>
            <select value={a.section} onChange={(e) => setRow(i, "section", e.target.value)} data-testid={`staff-assign-section-${i}`}>{meta.sections.map((s) => <option key={s}>{s}</option>)}</select>
            <input required minLength={2} value={a.subject} onChange={(e) => setRow(i, "subject", e.target.value)} placeholder="Subject" data-testid={`staff-assign-subject-${i}`} />
            <button type="button" className="erp-icon danger" onClick={() => setForm({ ...form, assignments: form.assignments.filter((_, n) => n !== i) })} data-testid={`staff-assign-remove-${i}`}><Trash2 size={15} /></button>
          </div>
        ))}
        <button type="button" className="erp-btn ghost" onClick={() => setForm({ ...form, assignments: [...form.assignments, { class_name: "Class 1", section: "A", subject: "" }] })} data-testid="staff-assign-add"><Plus size={15} /> Add class assignment</button>
        <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={onClose}>Cancel</button><button className="erp-btn" disabled={saving} data-testid="staff-save-button">{saving ? "Saving…" : "Save"}</button></div>
      </form>
    </div>
  );
}

export default function Staff() {
  const { can } = useOutletContext();
  const api = useApi();
  const { data, error, reload } = useLoad("/staff");
  const [dialog, setDialog] = useState(null);
  const [query, setQuery] = useState("");
  if (!data) return <Loading error={error} />;
  const editable = can("staffmember:write");
  const remove = async (p) => {
    if (!window.confirm(`Remove ${p.name} from the staff list?`)) return;
    try { await api("delete", `/staff/${p.id}`); toast.success("Staff member removed"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  const rows = data.staff.filter((p) => `${p.name} ${p.employee_no} ${p.designation} ${p.subjects.join(" ")}`.toLowerCase().includes(query.toLowerCase()));
  return (
    <div data-testid="erp-staff">
      <PageHead icon={Briefcase} title="Teachers & Staff" text="Profiles, subjects and class assignments">
        {editable && <button className="erp-btn" onClick={() => setDialog({})} data-testid="add-staff-button"><UserPlus size={16} /> Add Staff Member</button>}
      </PageHead>
      <div className="erp-kpis four">
        <Kpi icon={Users} label="Total Staff" value={data.stats.total} testid="staff-kpi-total" />
        <Kpi icon={BookOpen} label="Teaching" value={data.stats.teaching} tone="blue" testid="staff-kpi-teaching" />
        <Kpi icon={Briefcase} label="Non-Teaching" value={data.stats.non_teaching} tone="teal" testid="staff-kpi-non-teaching" />
        <Kpi icon={Users} label="On Leave" value={data.stats.on_leave} tone="orange" testid="staff-kpi-leave" />
      </div>
      {!editable && <p className="erp-note">Only an administrator can add or change staff records.</p>}
      <div className="erp-filters"><div className="erp-search"><Briefcase size={18} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name, designation or subject…" data-testid="staff-search-input" /></div></div>
      <Card className="flush" testid="staff-table-card">
        {rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="staff-table">
          <thead><tr><th>Staff Member</th><th>Designation</th><th>Subjects</th><th>Class Assignments</th><th>Contact</th><th>Status</th>{editable && <th>Actions</th>}</tr></thead>
          <tbody>{rows.map((p) => (
            <tr key={p.id} data-testid={`staff-row-${p.employee_no}`}>
              <td><span className="erp-person"><Photo name={p.name} size={38} /><span><b>{p.name}</b><small>{p.employee_no} · {p.category}</small></span></span></td>
              <td>{p.designation || "—"}{p.class_teacher_of && <small style={{ display: "block", color: "#5d7389" }}>Class teacher: {p.class_teacher_of}</small>}</td>
              <td><div className="erp-chips">{p.subjects.length ? p.subjects.map((s) => <span key={s}>{s}</span>) : "—"}</div></td>
              <td><div className="erp-chips">{p.assignments.length ? p.assignments.map((a, i) => <span key={i}>{a.class_name}-{a.section}: {a.subject}</span>) : "—"}</div></td>
              <td><Phone size={13} /> {p.mobile}</td><td><Badge>{p.status}</Badge></td>
              {editable && <td className="erp-actions"><button title="Edit" onClick={() => setDialog(p)} data-testid={`staff-edit-${p.employee_no}`}><Pencil size={16} /></button>
                {can("staffmember:delete") && <button title="Remove" className="danger" onClick={() => remove(p)} data-testid={`staff-delete-${p.employee_no}`}><Trash2 size={16} /></button>}</td>}
            </tr>))}</tbody>
        </table></div> : <Empty>{data.staff.length ? "No staff match this search." : "No teachers or staff added yet."}</Empty>}
      </Card>
      {dialog && <StaffDialog person={dialog.id ? dialog : null} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} />}
    </div>
  );
}

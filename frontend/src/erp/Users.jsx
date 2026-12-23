import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Ban, Camera, Briefcase, Crown, Eye, EyeOff, GraduationCap, KeyRound, LayoutGrid, Pencil, RotateCcw, Save, Search, Settings, ShieldCheck, Trash2, User, UserCog, UserPlus, Users as UsersIcon } from "lucide-react";
import { toast } from "sonner";
import { errorText, shortDate, useApi, useLoad } from "@/erp/api";
import { Card, Empty, Field, Kpi, Loading, PageHead } from "@/erp/ui";

const ROLE = { admin: "Administrator", principal: "Principal", staff: "Office Staff", teacher: "Teacher", driver: "Van Driver", pending: "Parent / Student" };
const BLANK = { name: "", email: "", phone: "", dob: "", address: "", gender: "", role: "staff", department: "", designation: "", employee_no: "", password: "", confirm: "", modules: null, access_level: "full", valid_until: "", active: true };
const initials = (name) => (name || "?").split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();

// Photo from storage, or the person's initials.
function Avatar({ user, big }) {
  const api = useApi();
  const [url, setUrl] = useState("");
  useEffect(() => {
    let blobUrl = "";
    setUrl("");
    if (user.has_photo) api("get", `/user-control/${user.user_id}/photo`, undefined, { responseType: "blob" }).then((blob) => { blobUrl = URL.createObjectURL(blob); setUrl(blobUrl); }).catch(() => {});
    return () => blobUrl && URL.revokeObjectURL(blobUrl);
  }, [api, user.user_id, user.has_photo, user.photo_version]);
  return <span className={`uc-avatar ${big ? "big" : ""}`}>{url ? <img src={url} alt={user.name || user.email} /> : initials(user.name || user.email)}</span>;
}

const PHOTO_OK = (file) => (["image/jpeg", "image/png", "image/webp"].includes(file.type) && file.size <= 2 * 1024 * 1024) || (toast.error("Use a JPG, PNG or WEBP photo up to 2 MB"), false);
const sendPhoto = (api, userId, file) => { const body = new FormData(); body.append("file", file); return api("post", `/user-control/${userId}/photo`, body); };

function strength(pw) {
  const score = [pw.length >= 8, pw.length >= 12, /[A-Z]/.test(pw) && /[a-z]/.test(pw), /\d/.test(pw), /[^A-Za-z0-9]/.test(pw)].filter(Boolean).length;
  return { score, label: ["Too short", "Weak", "Weak", "Fair", "Good", "Strong"][score], tone: score >= 4 ? "#16a34a" : score === 3 ? "#f59e0b" : "#e11d48" };
}

// Module switches. `modules` null = everything the role allows.
function ModuleSwitches({ catalog, role, modules, onChange, disabled }) {
  const available = Object.keys(catalog).filter((m) => catalog[m].includes(role));
  const on = (m) => modules === null || modules.includes(m);
  const toggle = (m) => { const next = available.filter((x) => (x === m ? !on(x) : on(x))); onChange(next.length === available.length ? null : next); };
  if (!available.length) return <Empty>This role has no ERP modules. Parents and students only see their own child’s fees, attendance and results.</Empty>;
  return (
    <>
      <label className="uc-all"><input type="checkbox" checked={modules === null} disabled={disabled} onChange={(e) => onChange(e.target.checked ? null : [])} data-testid="modules-select-all" /> Select All Modules</label>
      <div className="uc-modules" data-testid="module-switches">{available.map((m) => <label key={m}><span>{m}</span><input type="checkbox" className="erp-switch" checked={on(m)} disabled={disabled} onChange={() => toggle(m)} data-testid={`module-${m.toLowerCase().replace(/[^a-z]+/g, "-")}`} /></label>)}</div>
    </>
  );
}

function PasswordInput({ value, onChange, testid, ...rest }) {
  const [show, setShow] = useState(false);
  return <div className="uc-pass"><input type={show ? "text" : "password"} value={value} onChange={onChange} autoComplete="new-password" data-testid={testid} {...rest} /><button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button></div>;
}

// ---------- Add New User ----------
export function UserForm() {
  const api = useApi();
  const navigate = useNavigate();
  const { data, error } = useLoad("/user-control");
  const [form, setForm] = useState(BLANK);
  const [saving, setSaving] = useState(false);
  const [photo, setPhoto] = useState(null);
  const [preview, setPreview] = useState("");
  useEffect(() => { if (!photo) return setPreview(""); const u = URL.createObjectURL(photo); setPreview(u); return () => URL.revokeObjectURL(u); }, [photo]);
  if (!data) return <Loading error={error} />;
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), "data-testid": `user-${k}-input` });
  const s = strength(form.password);
  const save = async (e) => {
    e.preventDefault();
    if (form.password !== form.confirm) return toast.error("The two passwords are not the same");
    setSaving(true);
    try {
      const { confirm, ...body } = form;
      const user = await api("post", "/user-control", { ...body, email: body.email.trim() || null });
      if (photo) await sendPhoto(api, user.user_id, photo).catch(() => toast.warning("The user was created, but the photo could not be saved. Add it from User Details."));
      toast.success(`${user.name} can now log in with mobile number ${user.phone} and the password you typed`);
      navigate("/erp/users");
    } catch (err) { toast.error(errorText(err)); } finally { setSaving(false); }
  };
  return (
    <form onSubmit={save} data-testid="erp-user-form">
      <PageHead icon={UserPlus} title="Add New User" text="Register a new user and assign permissions"><Link className="erp-btn ghost" to="/erp/users" data-testid="user-back-button"><ArrowLeft size={16} /> Back to Users</Link></PageHead>
      <div className="erp-grid two">
        <Card className="panel" title="Personal Details" icon={User}>
          <div className="uc-photo"><span className="uc-avatar big">{preview ? <img src={preview} alt="New user" /> : <User size={34} />}</span>
            <label className="erp-btn ghost"><Camera size={15} /> {photo ? "Change Photo" : "Upload Photo"}<input type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={(e) => { const f = e.target.files[0]; if (f && PHOTO_OK(f)) setPhoto(f); e.target.value = ""; }} data-testid="user-photo-input" /></label><small>JPG, PNG (Max 2MB)</small></div>
          <div className="erp-fields">
            <Field label="Full Name" required><input required minLength={2} {...bind("name")} /></Field>
            <Field label="Mobile Number (used to log in)" required><input required inputMode="tel" pattern="[+0-9][0-9 \-]{9,16}" title="Enter a 10-digit mobile number" {...bind("phone")} placeholder="10-digit mobile number" /></Field>
            <Field label="Email Address (optional)"><input type="email" {...bind("email")} placeholder="name@schoolofethics.in" /></Field>
            <Field label="Date of Birth"><input type="date" {...bind("dob")} /></Field>
            <Field label="Address"><input {...bind("address")} /></Field>
            <Field label="Gender"><select {...bind("gender")}><option value="">Select</option><option>Male</option><option>Female</option><option>Other</option></select></Field>
          </div>
        </Card>
        <Card className="panel" title="Role & Department" icon={UsersIcon}>
          <div className="erp-fields">
            <Field label="Select Role" required><select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value, modules: null })} data-testid="user-role-input">{data.roles.map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}</select></Field>
            <Field label="Department"><input {...bind("department")} placeholder="e.g. Mathematics, Office" /></Field>
            <Field label="Designation"><input {...bind("designation")} placeholder="e.g. Assistant Teacher" /></Field>
            <Field label="Employee ID"><input {...bind("employee_no")} /></Field>
          </div>
          {form.role === "teacher" && <p className="erp-note">A teacher’s classes come from Teachers &amp; Staff: add the teacher in Teachers &amp; Staff instead; they then appear here and you only set a password.</p>}
          {form.role === "pending" && <p className="erp-note">A parent or student sees a child only when this same email is saved on that student’s record.</p>}
        </Card>
      </div>
      <div className="erp-grid two">
        <Card className="panel" title="Login Credentials" icon={KeyRound}>
          <div className="erp-fields">
            <Field label="Password" required><PasswordInput required minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} testid="user-password-input" /></Field>
            <Field label="Confirm Password" required><PasswordInput required value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} testid="user-confirm-input" /></Field>
          </div>
          <div className="uc-strength" data-testid="user-password-strength"><span>Password Strength:</span><div><i style={{ width: `${s.score * 20}%`, background: s.tone }} /></div><b style={{ color: s.tone }}>{form.password ? s.label : "—"}</b></div>
          <p className="erp-note">The user logs in with the mobile number above and this password. Tell them the password yourself; it is not sent by SMS or email. You can change it any time from User Details › Password.</p>
        </Card>
        <Card className="panel" title="Module Permissions" icon={LayoutGrid}><ModuleSwitches catalog={data.modules} role={form.role} modules={form.modules} onChange={(modules) => setForm({ ...form, modules })} /></Card>
      </div>
      <Card className="panel" title="Additional Settings" icon={Settings}>
        <div className="erp-fields five">
          <Field label="Account Status"><label className="uc-status"><input type="checkbox" className="erp-switch" checked={form.active} onChange={(e) => setForm({ ...form, active: e.target.checked })} data-testid="user-active-switch" /> {form.active ? "Active" : "Inactive"}</label></Field>
          <Field label="Access Level"><select {...bind("access_level")}><option value="full">Full Access</option><option value="view">View Only</option></select></Field>
          <Field label="Valid Until"><input type="date" {...bind("valid_until")} /></Field>
        </div>
        <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={() => { setForm(BLANK); setPhoto(null); }} data-testid="user-reset-button"><RotateCcw size={16} /> Reset Form</button>
          <button className="erp-btn" disabled={saving} data-testid="user-create-button"><UserPlus size={16} /> {saving ? "Creating…" : "Create User"}</button></div>
      </Card>
    </form>
  );
}

// A Teachers & Staff record that has no login yet: the administrator only types a password.
function StaffLogin({ user, onSaved }) {
  const api = useApi();
  const [password, setPassword] = useState("");
  const remove = async () => {
    if (!window.confirm(`Delete ${user.name}? Their Teachers & Staff record is removed. This cannot be undone here.`)) return;
    try { await api("delete", `/user-control/${user.user_id}`); toast.success(`${user.name} deleted`); onSaved(); } catch (err) { toast.error(errorText(err)); }
  };
  const create = async (e) => {
    e.preventDefault();
    try { await api("post", `/user-control/staff/${user.staff_id}/login`, { password }); toast.success(`${user.name} can now log in with mobile number ${user.phone}`); onSaved(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <Card className="panel" title="User Details" icon={User} testid="staff-login-card">
      <div className="uc-head"><span className="uc-avatar big">{initials(user.name)}</span><div><h3>{user.name} <span className="erp-badge inactive">No login yet</span></h3>
        <dl><dt>Role</dt><dd>{ROLE[user.role]}</dd><dt>Mobile</dt><dd>{user.phone || "—"}</dd><dt>Designation</dt><dd>{user.designation || "—"}</dd><dt>Employee ID</dt><dd>{user.employee_no || "—"}</dd></dl></div></div>
      <p className="erp-note">Added from Teachers &amp; Staff. Type a password to let this person log in with their mobile number{user.phone ? ` ${user.phone}` : " (add the mobile number on the staff record first)"}. Deleting the staff record deletes this login too.</p>
      <form onSubmit={create} data-testid="staff-login-form"><Field label="Password" required><PasswordInput required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} testid="staff-login-password-input" /></Field>
        <div className="erp-formactions"><button type="button" className="erp-btn uc-off" onClick={remove} data-testid="staff-login-delete-button"><Trash2 size={16} /> Delete</button><button className="erp-btn" disabled={!user.phone} data-testid="staff-login-create-button"><KeyRound size={16} /> Set Password &amp; Create Login</button></div></form>
    </Card>
  );
}

// ---------- User details panel ----------
function Details({ user, catalog, roles, onSaved }) {
  const api = useApi();
  const [form, setForm] = useState(null);
  const [tab, setTab] = useState("permissions");
  useEffect(() => { setForm({ ...user, password: "" }); setTab("permissions"); }, [user]);
  if (!form) return null;
  const bind = (k) => ({ value: form[k] ?? "", onChange: (e) => setForm({ ...form, [k]: e.target.value }), "data-testid": `detail-${k}-input` });
  const save = async (changes = {}) => {
    const f = { ...form, ...changes };
    try {
      await api("put", `/user-control/${user.user_id}`, { name: f.name || f.email, phone: f.phone, dob: f.dob, address: f.address, gender: f.gender, department: f.department, designation: f.designation, employee_no: f.employee_no,
        role: f.role, modules: f.modules, access_level: f.access_level, valid_until: f.valid_until, active: f.active, password: f.password });
      toast.success(`${f.name || f.email} updated`); onSaved();
    } catch (err) { toast.error(errorText(err)); }
  };
  const remove = async () => {
    const staff = user.role === "staff" || user.role === "teacher";
    if (!window.confirm(`Delete ${user.name || user.email} for good? They can no longer log in${staff ? ", and their Teachers & Staff record is removed too" : ""}. This cannot be undone here.`)) return;
    try { const out = await api("delete", `/user-control/${user.user_id}`); toast.success(`${user.name || user.email} deleted${out.staff_removed ? " with their staff record" : ""}`); onSaved(); } catch (err) { toast.error(errorText(err)); }
  };
  const changePhoto = async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file || !PHOTO_OK(file)) return;
    try { await sendPhoto(api, user.user_id, file); toast.success("Photo saved"); onSaved(); } catch (err) { toast.error(errorText(err)); }
  };
  const TABS = [["permissions", "Permissions", ShieldCheck], ["profile", "Profile", User], ["password", "Password", KeyRound]];
  if (user.protected) return (
    <Card className="panel" title="User Details" icon={User} testid="user-details">
      <div className="uc-head"><div className="uc-photo"><Avatar user={user} big /></div>
        <div><h3>{user.name || "—"} <span className="erp-badge active">Active</span> <span className="erp-badge on-hold" data-testid="user-protected-badge">Protected</span></h3>
          <dl><dt>Role</dt><dd>{ROLE[user.role]}</dd><dt>Login Mobile</dt><dd>{user.phone || "—"}</dd><dt>Email</dt><dd>{user.email}</dd><dt>Joined</dt><dd>{shortDate(user.created_at)}</dd></dl></div></div>
      <p className="erp-note" data-testid="user-protected-note"><ShieldCheck size={15} /> This is the school's main administrator login. It is protected: nobody can edit, deactivate or delete it here.</p>
    </Card>);
  return (
    <Card className="panel" title="User Details" icon={User} testid="user-details">
      <div className="uc-head"><div className="uc-photo"><Avatar user={user} big /><label className="erp-btn ghost"><Camera size={15} /> Change Photo<input type="file" hidden accept="image/jpeg,image/png,image/webp" onChange={changePhoto} data-testid="detail-photo-input" /></label></div>
        <div><h3>{user.name || "—"} <span className={`erp-badge ${user.active ? "active" : "inactive"}`}>{user.active ? "Active" : "Inactive"}</span></h3>
          <dl><dt>Role</dt><dd>{ROLE[user.role]}</dd><dt>Login Mobile</dt><dd>{user.phone || "Not saved (uses email)"}</dd><dt>Email</dt><dd>{user.email}</dd><dt>Department</dt><dd>{user.department || "—"}</dd><dt>Employee ID</dt><dd>{user.employee_no || "—"}</dd><dt>Joined</dt><dd>{shortDate(user.created_at)}</dd></dl></div></div>
      <div className="erp-tabs" role="tablist">{TABS.map(([k, label, Icon]) => <button type="button" key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => setTab(k)} data-testid={`detail-tab-${k}`}><Icon size={15} /> {label}</button>)}</div>
      {tab === "permissions" && <>
        <div className="erp-fields"><Field label="Role"><select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value, modules: null })} data-testid="detail-role-input">{roles.map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}</select></Field>
          <Field label="Access Level"><select {...bind("access_level")}><option value="full">Full Access</option><option value="view">View Only</option></select></Field>
          <Field label="Valid Until"><input type="date" {...bind("valid_until")} /></Field></div>
        <h4 className="uc-sub">Module Access</h4>
        <ModuleSwitches catalog={catalog} role={form.role} modules={form.modules} onChange={(modules) => setForm({ ...form, modules })} />
      </>}
      {tab === "profile" && <div className="erp-fields"><Field label="Full Name" required><input {...bind("name")} /></Field><Field label="Mobile Number (used to log in)"><input inputMode="tel" {...bind("phone")} /></Field><Field label="Date of Birth"><input type="date" {...bind("dob")} /></Field>
        <Field label="Gender"><select {...bind("gender")}><option value="">Select</option><option>Male</option><option>Female</option><option>Other</option></select></Field><Field label="Address"><input {...bind("address")} /></Field>
        <Field label="Department"><input {...bind("department")} /></Field><Field label="Designation"><input {...bind("designation")} /></Field><Field label="Employee ID"><input {...bind("employee_no")} /></Field></div>}
      {tab === "password" && <><Field label="New Password (leave blank to keep the current one)"><PasswordInput value={form.password} minLength={8} onChange={(e) => setForm({ ...form, password: e.target.value })} testid="detail-password-input" /></Field>
        <p className="erp-note">Saving a new password signs this user out of their other devices. Tell them the new password yourself.</p></>}
      <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={() => setForm({ ...user, password: "" })} data-testid="detail-reset-button"><RotateCcw size={16} /> Reset</button>
        <button type="button" className="erp-btn" onClick={() => save()} data-testid="detail-update-button"><Save size={16} /> Update User</button>
        <button type="button" className={`erp-btn ${user.active ? "uc-off" : "green"}`} onClick={() => save({ active: !user.active, valid_until: user.active ? form.valid_until : "" })} data-testid="detail-deactivate-button"><Ban size={16} /> {user.active ? "Deactivate" : "Activate"}</button>
        <button type="button" className="erp-btn uc-off" onClick={remove} data-testid="detail-delete-button"><Trash2 size={16} /> Delete User</button></div>
    </Card>
  );
}

// ---------- User Control ----------
export default function UserControl() {
  const { data, error, reload } = useLoad("/user-control");
  const [q, setQ] = useState("");
  const [role, setRole] = useState("");
  const [picked, setPicked] = useState("");
  if (!data) return <Loading error={error} />;
  const users = data.users.filter((u) => (!role || u.role === role) && `${u.name} ${u.email} ${u.phone} ${u.department}`.toLowerCase().includes(q.toLowerCase()));
  const current = data.users.find((u) => u.user_id === picked) || users[0];
  const c = data.counts;
  return (
    <div data-testid="erp-users">
      <PageHead icon={UserCog} title="User Control" text="Manage users, roles and permissions"><Link className="erp-btn" to="/erp/users/new" data-testid="user-add-button"><UserPlus size={16} /> Add New User</Link></PageHead>
      <div className="erp-kpis five">
        <Kpi icon={UsersIcon} label="Total Users" value={c.total} testid="users-kpi-total" /><Kpi icon={Crown} label="Administrators" value={c.admin} tone="blue" testid="users-kpi-admin" />
        <Kpi icon={Briefcase} label="Office Staff" value={c.staff} tone="teal" testid="users-kpi-staff" /><Kpi icon={GraduationCap} label="Teachers" value={c.teacher} tone="orange" testid="users-kpi-teacher" />
        <Kpi icon={UsersIcon} label="Parents / Students" value={c.pending} hint={c.inactive ? `${c.inactive} inactive users` : ""} tone="red" testid="users-kpi-pending" />
      </div>
      <div className="erp-grid uc">
        <Card className="panel flush" title="Users List" icon={UsersIcon} testid="users-card"
          action={<div className="erp-inline" style={{ margin: 0 }}><div className="erp-search small"><Search size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search users…" data-testid="users-search-input" /></div>
            <select value={role} onChange={(e) => setRole(e.target.value)} data-testid="users-role-filter"><option value="">All Roles</option>{data.roles.map((r) => <option key={r} value={r}>{ROLE[r]}</option>)}</select></div>}>
          {users.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="users-table"><thead><tr><th>Name</th><th>Role</th><th>Department</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>{users.map((u) => <tr key={u.user_id} className={current && u.user_id === current.user_id ? "picked" : ""} onClick={() => setPicked(u.user_id)} data-testid={`user-row-${u.email || u.user_id}`}>
              <td><div className="uc-name"><Avatar user={u} /><span><b>{u.name || "—"}</b><small>{u.phone || u.email}</small></span></div></td>
              <td><span className={`uc-role ${u.role}`}>{ROLE[u.role]}</span></td><td>{u.department || "—"}</td>
              <td><span className={`uc-dot ${u.active ? "on" : ""}`}>{u.no_login ? "No login yet" : u.active ? "Active" : "Inactive"}</span></td>
              <td><button className="erp-iconbtn" title="Edit" onClick={() => setPicked(u.user_id)} data-testid={`user-edit-${u.email || u.user_id}`}><Pencil size={15} /></button></td></tr>)}</tbody></table></div> : <Empty>No users match.</Empty>}
          <p className="uc-count">Showing {users.length} of {c.total} users</p>
        </Card>
        {current?.no_login ? <StaffLogin user={current} onSaved={reload} /> : current ? <Details user={current} catalog={data.modules} roles={data.roles} onSaved={reload} /> : <Card className="panel" title="User Details" icon={User}><Empty>Choose a user from the list.</Empty></Card>}
      </div>
    </div>
  );
}

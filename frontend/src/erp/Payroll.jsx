import { useEffect, useState } from "react";
import { Link, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { Bar, BarChart, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Banknote, CalendarCheck, CheckCircle2, Clock, FileText, Info, Layers, Pencil, Plus, Printer, Receipt as ReceiptIcon, RotateCcw, Save, Trash2, Users, Wallet } from "lucide-react";
import { toast } from "sonner";
import { errorText, money, shortDate, todayIso, useApi, useLoad } from "@/erp/api";
import { BlobImg } from "@/erp/AppCommon";
import { Card, Empty, Field, Kpi, Loading, PageHead, SchoolHead } from "@/erp/ui";
import { Approvals, Expenses, PayrollReports } from "@/erp/PayrollMore";

export const monthName = (m) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
export const thisMonth = () => todayIso().slice(0, 7);
export const StatusBadge = ({ status }) => <span className={`erp-badge ${{ Paid: "active", Approved: "active", Pending: "on-hold", Rejected: "overdue" }[status]}`}>{status}</span>;
const lakh = (v) => (v >= 100000 ? `${Math.round(v / 10000) / 10}L` : v >= 1000 ? `${Math.round(v / 1000)}K` : v);
const PARTS = [["basic", "Basic Salary (₹)"], ["hra", "HRA (₹)"], ["allowances", "Other Allowances (₹)"], ["pf", "PF (₹)"], ["tds", "TDS (₹)"], ["other_deductions", "Other Deductions (₹)"]];
const num = (v) => Number(v) || 0;
// Same sum as the server: gross less the cut for absent days, less PF, TDS and other deductions.
const workOut = (f, workingDays, absent) => {
  const gross = num(f.basic) + num(f.hra) + num(f.allowances);
  const cut = workingDays ? Math.round((gross * absent) / workingDays) : 0;
  const deductions = num(f.pf) + num(f.tds) + num(f.other_deductions);
  return { gross, cut, deductions, net: Math.max(0, Math.round(gross - cut - deductions)) };
};

// ---------- Dashboard ----------
function Overview({ go }) {
  const [month, setMonth] = useState(thisMonth());
  const { data, error } = useLoad(`/payroll/overview?month=${month}`);
  if (!data) return <Loading error={error} />;
  return (
    <div data-testid="payroll-overview">
      <div className="erp-kpis">
        <Kpi icon={Users} label="Total Staff" value={data.total_staff} tone="blue" testid="payroll-kpi-staff" />
        <Kpi icon={Banknote} label={`Payroll · ${monthName(month)}`} value={money(data.month_payroll)} tone="teal" testid="payroll-kpi-payroll" />
        <Kpi icon={ReceiptIcon} label="Approved Expenses (month)" value={money(data.expenses)} testid="payroll-kpi-expenses" />
        <Kpi icon={Clock} label="Waiting for Approval" value={data.pending_salaries + data.pending_expenses} hint={`${data.pending_salaries} salaries, ${data.pending_expenses} expenses`} tone="orange" testid="payroll-kpi-pending" />
      </div>
      <div className="erp-grid two">
        <Card title="Payroll Overview" icon={BarChart3} testid="payroll-trend-card" action={<input type="month" className="erp-dateinput" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} data-testid="payroll-overview-month" />}>
          {data.trend.some((t) => t.salary) ? <ResponsiveContainer width="100%" height={260}><BarChart data={data.trend} margin={{ left: -8, right: 8, top: 10 }}><XAxis dataKey="label" tickLine={false} axisLine={false} /><YAxis tickFormatter={lakh} tickLine={false} axisLine={false} />
            <Tooltip formatter={(v) => money(v)} /><Legend /><Bar dataKey="salary" name="Net Salary" fill="#1583d8" radius={[6, 6, 0, 0]} /><Bar dataKey="deductions" name="Deductions" fill="#f59e0b" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer>
            : <Empty>No salaries added in the last six months.</Empty>}
        </Card>
        <Card className="flush" title={`Recent Salaries · ${monthName(month)}`} icon={Users} testid="payroll-recent-card" action={<button className="erp-link" onClick={() => go("slips")} data-testid="payroll-recent-view-all">View all →</button>}>
          {data.recent.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Staff Name</th><th>Designation</th><th>Net Salary</th><th>Status</th><th>Paid On</th></tr></thead>
            <tbody>{data.recent.map((s) => <tr key={s.id}><td><b>{s.name}</b></td><td>{s.designation || "—"}</td><td>{money(s.net)}</td><td><StatusBadge status={s.status} /></td><td>{s.payment ? shortDate(s.payment.paid_on) : "—"}</td></tr>)}</tbody></table></div>
            : <Empty>No salaries added for this month yet.</Empty>}
        </Card>
      </div>
    </div>
  );
}

// ---------- 1. Add New Staff Salary ----------
function SalaryForm({ go }) {
  const api = useApi();
  const [params] = useSearchParams();
  const { data: list, error } = useLoad("/payroll/staff");
  const [staffId, setStaffId] = useState(params.get("staff") || "");
  const [month, setMonth] = useState(params.get("month") || thisMonth());
  const [info, setInfo] = useState(null);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const fill = (d) => setForm({ ...(d.saved || d.amounts), absent_days: d.saved ? d.saved.absent_days : d.attendance.absent, remarks: d.saved ? d.saved.remarks : "" });
  useEffect(() => {
    setInfo(null); setForm(null);
    if (!staffId || !month) return;
    let live = true;
    api("get", `/payroll/prefill?staff_id=${staffId}&month=${month}`).then((d) => { if (live) { setInfo(d); fill(d); } }).catch((err) => toast.error(errorText(err)));
    return () => { live = false; };
  }, [api, staffId, month]);
  if (!list) return <Loading error={error} />;
  const att = info?.attendance;
  const paid = info?.saved?.status === "Paid";
  const sum = form && att ? workOut(form, att.working_days, num(form.absent_days)) : null;
  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const out = await api("post", "/payroll/salaries", { staff_id: staffId, month, ...Object.fromEntries(PARTS.map(([k]) => [k, num(form[k])])), absent_days: num(form.absent_days), remarks: form.remarks });
      toast.success(`${out.updated ? "Salary updated" : "Salary saved"}: ${money(out.net)} for ${info.staff.name}. It now waits for approval.`);
      go("approvals");
    } catch (err) { toast.error(errorText(err)); } finally { setSaving(false); }
  };
  return (
    <form onSubmit={save} data-testid="payroll-salary-form">
      <div className="erp-filters">
        <select required value={staffId} onChange={(e) => setStaffId(e.target.value)} data-testid="salary-staff-select"><option value="">Choose a teacher or staff member</option>{list.staff.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.employee_no}){p.designation ? ` · ${p.designation}` : ""}</option>)}</select>
        <input type="month" required value={month} max={thisMonth()} onChange={(e) => setMonth(e.target.value)} data-testid="salary-month-input" />
      </div>
      {!list.staff.length && <Empty>Add teachers and staff in Teachers &amp; Staff first.</Empty>}
      {staffId && !info && <Loading />}
      {info && form && <>
        <div className="erp-grid two">
          <Card title="Staff Details" icon={Users} testid="salary-staff-card"><div className="pr-person"><BlobImg path={info.staff.has_photo ? `/staff/${info.staff.id}/photo` : ""} name={info.staff.name} className="pr" />
            <div><h3>{info.staff.name}</h3><p>Staff ID: {info.staff.employee_no || "—"}</p><p>Department: {info.staff.department || info.staff.category || "—"}</p><p>Designation: {info.staff.designation || "—"}</p></div></div></Card>
          <Card title={`Attendance · ${monthName(month)}`} icon={CalendarCheck} testid="salary-attendance-card">
            {att.tracked ? <><div className="pr-att">{[["Working Days", att.working_days], ["Present", att.present], ["Leave", att.leave], ["Absent", att.absent], ["Late", att.late], ["Attendance", att.percent == null ? "—" : `${att.percent}%`]].map(([k, v]) => <div key={k}><span>{k}</span><b data-testid={`salary-att-${k.toLowerCase().replace(" ", "-")}`}>{v}</b></div>)}</div>
              <p className="erp-note ok"><CheckCircle2 size={15} /> Fetched automatically from Staff Attendance. Every day of the month is a working day; days after today are not counted as absent.</p></>
              : <p className="erp-note" data-testid="salary-att-untracked"><Info size={15} /> {info.staff.name} has no login, so there are no check-ins to count. Nothing is cut unless you type the absent days below.</p>}
          </Card>
        </div>
        <div className="erp-grid two">
          <Card className="panel" title="Salary Details" icon={Wallet} testid="salary-details-card">
            {paid && <p className="erp-note" data-testid="salary-paid-note">This salary is already paid and cannot be changed.</p>}
            {info.saved && !paid && <p className="erp-note">A {info.saved.status.toLowerCase()} salary is already saved for this month. Saving again replaces it and sends it for approval.</p>}
            {!info.saved && <p className="erp-note">{info.from_structure ? `Amounts are taken from the salary structure of ${info.staff.designation}.` : "No salary structure for this designation: the basic salary is taken from the staff record."}</p>}
            <div className="erp-fields three">{PARTS.map(([k, label]) => <Field key={k} label={label}><input type="number" min={0} step="1" required disabled={paid} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} data-testid={`salary-${k.replace("_", "-")}-input`} /></Field>)}
              <Field label={`Absent Days (cut from pay)${att.tracked ? ` · attendance says ${att.absent}` : ""}`}><input type="number" min={0} max={att.working_days} step="0.5" required disabled={paid} value={form.absent_days} onChange={(e) => setForm({ ...form, absent_days: e.target.value })} data-testid="salary-absent-input" /></Field></div>
            <dl className="pr-sum"><div><dt>Gross Salary</dt><dd>{money(sum.gross)}</dd></div><div><dt>Cut for {num(form.absent_days)} absent day(s) of {att.working_days}</dt><dd data-testid="salary-cut">− {money(sum.cut)}</dd></div><div><dt>PF + TDS + Other Deductions</dt><dd>− {money(sum.deductions)}</dd></div>
              <div className="net"><dt>Net Salary</dt><dd data-testid="salary-net">{money(sum.net)}</dd></div></dl>
            <Field label="Remarks (optional)"><textarea rows={2} maxLength={500} disabled={paid} value={form.remarks} onChange={(e) => setForm({ ...form, remarks: e.target.value })} data-testid="salary-remarks-input" /></Field>
            <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={() => fill(info)} data-testid="salary-reset-button"><RotateCcw size={16} /> Reset</button>
              <button className="erp-btn" disabled={saving || paid} data-testid="salary-save-button"><Save size={16} /> {saving ? "Saving…" : "Save Salary"}</button></div>
          </Card>
          <Card title="Attendance Summary (last 6 months)" icon={BarChart3} testid="salary-history-card" action={<Link className="erp-link" to="/erp/staff-attendance">View Attendance →</Link>}>
            <ResponsiveContainer width="100%" height={280}><BarChart data={info.history.map((h) => ({ ...h, label: monthName(h.month).slice(0, 3) }))} margin={{ left: -18, right: 8, top: 10 }}><XAxis dataKey="label" tickLine={false} axisLine={false} /><YAxis allowDecimals={false} tickLine={false} axisLine={false} />
              <Tooltip /><Legend /><Bar dataKey="present" name="Present" fill="#1583d8" radius={[6, 6, 0, 0]} /><Bar dataKey="absent" name="Absent" fill="#cbd5e1" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer>
          </Card>
        </div>
      </>}
    </form>
  );
}

// ---------- 2. Generate Salary Slip ----------
function Slips({ can, go }) {
  const api = useApi();
  const [month, setMonth] = useState(thisMonth());
  const { data, error, reload } = useLoad(`/payroll/salaries?month=${month}`);
  const remove = async (s) => {
    if (!window.confirm(`Delete the ${monthName(s.month)} salary of ${s.name}?`)) return;
    try { await api("delete", `/payroll/salaries/${s.id}`); toast.success("Salary deleted"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div data-testid="payroll-slips">
      <div className="erp-filters"><input type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} data-testid="slips-month-input" /></div>
      {!data ? <Loading error={error} /> : <Card className="flush" title={`Salaries · ${monthName(month)}`} icon={FileText} testid="slips-card">
        {data.salaries.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="slips-table"><thead><tr><th>Staff ID</th><th>Staff Name</th><th>Designation</th><th>Present / Absent</th><th>Gross</th><th>Deductions</th><th>Net Salary</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{data.salaries.map((s) => <tr key={s.id} data-testid={`slip-row-${s.employee_no}`}><td>{s.employee_no || "—"}</td><td><b>{s.name}</b></td><td>{s.designation || "—"}</td><td>{s.attendance.present} / {s.absent_days}</td><td>{money(s.gross)}</td><td>{money(s.total_deductions)}</td><td><b>{money(s.net)}</b></td><td><StatusBadge status={s.status} /></td>
            <td><div className="erp-inline" style={{ margin: 0 }}><Link className="erp-btn ghost sm" to={`/erp/payroll/slip/${s.id}`} data-testid={`slip-open-${s.employee_no}`}><Printer size={14} /> Salary Slip</Link>
              {can("payroll:write") && s.status !== "Paid" && <><button className="erp-icon" onClick={() => go("salary", { staff: s.staff_id, month: s.month })} aria-label="Edit salary" data-testid={`slip-edit-${s.employee_no}`}><Pencil size={15} /></button>
                <button className="erp-icon danger" onClick={() => remove(s)} aria-label="Delete salary" data-testid={`slip-delete-${s.employee_no}`}><Trash2 size={15} /></button></>}</div></td></tr>)}</tbody></table></div>
          : <Empty>No salaries added for {monthName(month)}.</Empty>}
      </Card>}
    </div>
  );
}

export function SalarySlip() {
  const { id } = useParams();
  const { data: s, error } = useLoad(`/payroll/salaries/${id}`);
  if (!s) return <Loading error={error} />;
  const earn = [["Basic Salary", s.basic], ["HRA", s.hra], ["Other Allowances", s.allowances]];
  const cut = [[`Absent days (${s.absent_days} of ${s.attendance.working_days})`, s.absence_cut], ["PF", s.pf], ["TDS", s.tds], ["Other Deductions", s.other_deductions]];
  return (
    <div data-testid="erp-salary-slip">
      <div className="erp-inline no-print" style={{ marginBottom: 16 }}><Link className="erp-btn ghost" to="/erp/payroll?tab=slips" data-testid="slip-back">← Back to salaries</Link>
        <button className="erp-btn" onClick={() => window.print()} data-testid="slip-print-button"><Printer size={16} /> Print / Save as PDF</button></div>
      <section className="erp-receipt" data-testid="salary-slip-paper">
        <SchoolHead />
        <h3>SALARY SLIP · {monthName(s.month).toUpperCase()}</h3>
        {s.status !== "Paid" && <p className="erp-note" data-testid="slip-unpaid-note">This salary is {s.status.toLowerCase()}: it is not approved and paid yet.</p>}
        <div className="erp-receipt-meta">{[["Staff Name", s.name], ["Staff ID", s.employee_no || "—"], ["Department", s.department || s.category || "—"], ["Designation", s.designation || "—"], ["Days in Month", s.attendance.working_days], ["Present / Leave / Absent", `${s.attendance.present} / ${s.attendance.leave} / ${s.absent_days}`],
          ["Paid On", s.payment ? shortDate(s.payment.paid_on) : "—"], ["Payment", s.payment ? `${s.payment.mode} · ${s.payment.reference}` : "—"]].map(([a, b]) => <div key={a}><span>{a}</span><b>{b}</b></div>)}</div>
        <table><thead><tr><th>Earnings</th><th>Amount (₹)</th></tr></thead><tbody>{earn.map(([a, b]) => <tr key={a}><td>{a}</td><td>{money(b)}</td></tr>)}<tr className="total"><td>Gross Salary</td><td>{money(s.gross)}</td></tr></tbody></table>
        <table><thead><tr><th>Deductions</th><th>Amount (₹)</th></tr></thead><tbody>{cut.map(([a, b]) => <tr key={a}><td>{a}</td><td>{money(b)}</td></tr>)}<tr className="total"><td>Total Deductions</td><td>{money(s.total_deductions)}</td></tr>
          <tr className="total"><td>Net Salary</td><td data-testid="slip-net">{money(s.net)}</td></tr></tbody></table>
        {s.remarks && <p style={{ fontSize: 13 }}>Remarks: {s.remarks}</p>}
        <footer><span>Employee's Signature</span><span>Principal</span></footer>
      </section>
    </div>
  );
}

// ---------- 3. Salary Structure Management ----------
const NEW_STRUCTURE = { department: "Teaching", designation: "", basic: "", hra: 0, allowances: 0, pf: 0, tds: 0, other_deductions: 0 };
function Structures({ can }) {
  const api = useApi();
  const { data, error, reload } = useLoad("/payroll/structures");
  const [dept, setDept] = useState("");
  const [form, setForm] = useState(null);
  if (!data) return <Loading error={error} />;
  const edit = can("payroll:write");
  const save = async (e) => {
    e.preventDefault();
    try {
      await api("post", `/payroll/structures${form.id ? `?structure_id=${form.id}` : ""}`, { department: form.department, designation: form.designation, ...Object.fromEntries(PARTS.map(([k]) => [k, num(form[k])])) });
      toast.success("Salary structure saved"); setForm(null); reload();
    } catch (err) { toast.error(errorText(err)); }
  };
  const remove = async (s) => {
    if (!window.confirm(`Delete the salary structure of ${s.designation}? Salaries already saved are not changed.`)) return;
    try { await api("delete", `/payroll/structures/${s.id}`); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  const rows = data.structures.filter((s) => !dept || s.department === dept);
  return (
    <div data-testid="payroll-structures">
      <div className="erp-filters"><select value={dept} onChange={(e) => setDept(e.target.value)} data-testid="structure-dept-filter"><option value="">All departments</option><option>Teaching</option><option>Non-Teaching</option></select>
        <span style={{ flex: 1 }} />{edit && <button className="erp-btn" onClick={() => setForm(NEW_STRUCTURE)} data-testid="structure-add-button"><Plus size={16} /> Add New Structure</button>}</div>
      <p className="erp-note">The structure whose designation is the same as the staff member's designation fills in the amounts on Add Staff Salary.</p>
      <Card className="flush" title="Salary Structures" icon={Layers} testid="structures-card">
        {rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="structures-table"><thead><tr><th>Department</th><th>Designation</th><th>Basic Pay (₹)</th><th>HRA (₹)</th><th>Allowances (₹)</th><th>PF (₹)</th><th>TDS (₹)</th><th>Other Ded. (₹)</th>{edit && <th>Actions</th>}</tr></thead>
          <tbody>{rows.map((s) => <tr key={s.id} data-testid={`structure-row-${s.designation}`}><td>{s.department}</td><td><b>{s.designation}</b></td>{PARTS.map(([k]) => <td key={k}>{Math.round(s[k]).toLocaleString("en-IN")}</td>)}
            {edit && <td><button className="erp-icon" onClick={() => setForm(s)} aria-label="Edit structure" data-testid={`structure-edit-${s.designation}`}><Pencil size={15} /></button><button className="erp-icon danger" onClick={() => remove(s)} aria-label="Delete structure" data-testid={`structure-delete-${s.designation}`}><Trash2 size={15} /></button></td>}</tr>)}</tbody></table></div>
          : <Empty>No salary structures yet.</Empty>}
      </Card>
      {form && <div className="erp-modal" data-testid="structure-dialog"><form onSubmit={save}>
        <header><h2>{form.id ? "Edit" : "Add"} Salary Structure</h2><button type="button" className="erp-btn ghost" onClick={() => setForm(null)}>Close</button></header>
        <div className="erp-fields" style={{ marginTop: 14 }}>
          <Field label="Department" required><select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })} data-testid="structure-department-input"><option>Teaching</option><option>Non-Teaching</option></select></Field>
          <Field label="Designation" required><input required minLength={2} value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} placeholder="e.g. Teacher" data-testid="structure-designation-input" /></Field>
          {PARTS.map(([k, label]) => <Field key={k} label={label} required={k === "basic"}><input type="number" min={0} required value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} data-testid={`structure-${k.replace("_", "-")}-input`} /></Field>)}
        </div>
        <div className="erp-formactions"><button className="erp-btn" data-testid="structure-save-button"><Save size={16} /> Save Structure</button></div>
      </form></div>}
    </div>
  );
}

// ---------- Payroll & Expenses ----------
export default function Payroll() {
  const { can } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const edit = can("payroll:write");
  const tabs = [["overview", "Dashboard"], edit && ["salary", "Add Staff Salary"], ["slips", "Salary Slips"], ["structure", "Salary Structure"], ["expenses", edit ? "Add Expense" : "Expenses"], ["approvals", "Approvals"], ["reports", "Reports"]].filter(Boolean);
  const tab = tabs.some(([k]) => k === params.get("tab")) ? params.get("tab") : "overview";
  const go = (k, extra = {}) => setParams({ tab: k, ...extra });
  return (
    <div data-testid="erp-payroll">
      <PageHead icon={Wallet} title="Payroll & Expenses" text="Staff salaries worked out from attendance, expenses, approvals and reports">
        {edit && <button className="erp-btn" onClick={() => go("expenses")} data-testid="payroll-new-expense"><Plus size={16} /> New Expense</button>}</PageHead>
      <div className="erp-tabs" role="tablist">{tabs.map(([k, label]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => go(k)} data-testid={`payroll-tab-${k}`}>{label}</button>)}</div>
      {!edit && <p className="erp-note">You can view payroll and expenses. Only an administrator can add, approve or pay.</p>}
      {tab === "overview" && <Overview go={go} />}
      {tab === "salary" && <SalaryForm go={go} />}
      {tab === "slips" && <Slips can={can} go={go} />}
      {tab === "structure" && <Structures can={can} />}
      {tab === "expenses" && <Expenses can={can} />}
      {tab === "approvals" && <Approvals can={can} />}
      {tab === "reports" && <PayrollReports />}
    </div>
  );
}

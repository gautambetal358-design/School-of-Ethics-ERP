import { useState } from "react";
import { Cell, Bar, BarChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { BarChart3, Check, CheckCircle2, Clock, Download, Eye, FileSpreadsheet, PieChart as PieIcon, Receipt as ReceiptIcon, RotateCcw, Send, Trash2, Users, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { errorText, money, shortDate, todayIso, useApi, useLoad } from "@/erp/api";
import { Card, Empty, Field, Kpi, Loading } from "@/erp/ui";
import { monthName, StatusBadge, thisMonth } from "@/erp/Payroll";

const FILES = "application/pdf,image/jpeg,image/png,image/webp";
const fileOk = (file) => !file || file.size <= 8 * 1024 * 1024 || (toast.error("The file is larger than 8 MB"), false);
const openBlob = async (api, path) => { try { window.open(URL.createObjectURL(await api("get", path, undefined, { responseType: "blob" })), "_blank"); } catch (err) { toast.error(errorText(err)); } };
const save = async (api, path, name) => {
  try {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(await api("get", path, undefined, { responseType: "blob" })); link.download = name; link.click(); URL.revokeObjectURL(link.href);
  } catch { toast.error("Could not create the report. Please try again."); }
};
const COLORS = ["#1583d8", "#f97316", "#22c55e", "#eab308", "#8b5cf6", "#ec4899", "#14b8a6", "#64748b", "#ef4444"];
const lakh = (v) => (v >= 100000 ? `${Math.round(v / 10000) / 10}L` : v >= 1000 ? `${Math.round(v / 1000)}K` : v);

// ---------- 4. Add New Expense (+ list) ----------
const NEW_EXPENSE = { date: todayIso(), category: "", description: "", amount: "", remarks: "" };
function ExpenseTable({ rows, can, onDecide, onDelete }) {
  const api = useApi();
  if (!rows.length) return <Empty>No expenses here.</Empty>;
  return (
    <div className="erp-table-wrap"><table className="erp-table" data-testid="expense-table"><thead><tr><th>No.</th><th>Date</th><th>Category</th><th>Description</th><th>Amount (₹)</th><th>Submitted By</th><th>Status</th><th>Action</th></tr></thead>
      <tbody>{rows.map((e) => <tr key={e.id} data-testid={`expense-row-${e.expense_no}`}><td>{e.expense_no}</td><td>{shortDate(e.date)}</td><td>{e.category}</td><td>{e.description}{e.remarks && <small style={{ display: "block", color: "var(--muted)" }}>{e.remarks}</small>}{e.decision_remarks && <small style={{ display: "block", color: "var(--muted)" }}>Approver: {e.decision_remarks}</small>}</td>
        <td><b>{money(e.amount)}</b></td><td>{e.submitted_by_name || "—"}</td><td><StatusBadge status={e.status} /></td>
        <td><div className="erp-inline" style={{ margin: 0 }}>{e.has_bill && <button className="erp-btn ghost sm" onClick={() => openBlob(api, `/payroll/expenses/${e.id}/bill`)} data-testid={`expense-bill-${e.expense_no}`}><Eye size={14} /> Bill</button>}
          {can("payroll:write") && e.status === "Pending" && <><button className="erp-btn green sm" onClick={() => onDecide(e, "approve")} data-testid={`expense-approve-${e.expense_no}`}><Check size={14} /> Approve</button>
            <button className="erp-btn uc-off sm" onClick={() => onDecide(e, "reject")} data-testid={`expense-reject-${e.expense_no}`}><X size={14} /> Reject</button></>}
          {can("payroll:write") && e.status !== "Approved" && <button className="erp-icon danger" onClick={() => onDelete(e)} aria-label="Delete expense" data-testid={`expense-delete-${e.expense_no}`}><Trash2 size={15} /></button>}</div></td></tr>)}</tbody></table></div>
  );
}

function useExpenses(status) {
  const api = useApi();
  const loaded = useLoad(`/payroll/expenses?status=${status}`);
  const onDecide = async (e, action) => {
    const remarks = action === "reject" ? window.prompt(`Reason for rejecting ${e.expense_no} (${e.description})`) : "";
    if (remarks === null || (action === "reject" && !remarks.trim())) return;
    try { await api("post", `/payroll/expenses/${e.id}/decision`, { action, remarks }); toast.success(`${e.expense_no} ${action === "approve" ? "approved" : "rejected"}`); loaded.reload(); } catch (err) { toast.error(errorText(err)); }
  };
  const onDelete = async (e) => {
    if (!window.confirm(`Delete expense ${e.expense_no} (${e.description})?`)) return;
    try { await api("delete", `/payroll/expenses/${e.id}`); loaded.reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return { ...loaded, onDecide, onDelete };
}

export function Expenses({ can }) {
  const api = useApi();
  const [status, setStatus] = useState("");
  const { data, error, reload, onDecide, onDelete } = useExpenses(status);
  const [form, setForm] = useState(NEW_EXPENSE);
  const [file, setFile] = useState(null);
  const [saving, setSaving] = useState(false);
  if (!data) return <Loading error={error} />;
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), "data-testid": `expense-${k}-input` });
  const submit = async (e) => {
    e.preventDefault();
    const formEl = e.currentTarget;
    const body = new FormData();
    Object.entries(form).forEach(([k, v]) => body.append(k, v));
    if (file) body.append("file", file);
    setSaving(true);
    try { const out = await api("post", "/payroll/expenses", body); toast.success(`Expense ${out.expense_no} saved. It now waits for approval.`); setForm(NEW_EXPENSE); setFile(null); formEl.reset(); reload(); } catch (err) { toast.error(errorText(err)); } finally { setSaving(false); }
  };
  const c = data.counts;
  return (
    <div className={can("payroll:write") ? "erp-grid pr-exp" : ""} data-testid="payroll-expenses">
      {can("payroll:write") && <Card className="panel" title="Add New Expense" icon={ReceiptIcon} testid="expense-form-card"><form onSubmit={submit} data-testid="expense-form">
        <div className="erp-fields">
          <Field label="Expense Category" required><select required {...bind("category")}><option value="">Select category</option>{data.categories.map((k) => <option key={k}>{k}</option>)}</select></Field>
          <Field label="Date" required><input type="date" required max={todayIso()} {...bind("date")} /></Field>
          <Field label="Description" required wide><textarea rows={2} required minLength={3} maxLength={200} placeholder="Enter description…" {...bind("description")} /></Field>
          <Field label="Amount (₹)" required><input type="number" required min={1} step="0.01" {...bind("amount")} /></Field>
          <Field label="Upload Bill / Receipt (PDF, JPG, PNG)"><input type="file" accept={FILES} onChange={(e) => { const f = e.target.files[0]; if (!fileOk(f)) { e.target.value = ""; return; } setFile(f || null); }} data-testid="expense-file-input" /></Field>
          <Field label="Remarks (optional)" wide><input maxLength={500} placeholder="Enter remarks…" {...bind("remarks")} /></Field>
        </div>
        <div className="erp-formactions"><button type="reset" className="erp-btn ghost" onClick={() => { setForm(NEW_EXPENSE); setFile(null); }} data-testid="expense-reset-button"><RotateCcw size={16} /> Reset</button>
          <button className="erp-btn" disabled={saving} data-testid="expense-save-button"><Send size={16} /> {saving ? "Saving…" : "Save Expense"}</button></div>
      </form></Card>}
      <Card className="flush" title="Expense Management" icon={Wallet} testid="expense-list-card">
        <div className="erp-tabs small" role="tablist" style={{ margin: "0 20px 12px" }}>{[["", `All (${c.Pending + c.Approved + c.Rejected})`], ["Pending", `Pending (${c.Pending})`], ["Approved", `Approved (${c.Approved})`], ["Rejected", `Rejected (${c.Rejected})`]].map(([k, label]) =>
          <button key={k} role="tab" className={status === k ? "on" : ""} onClick={() => setStatus(k)} data-testid={`expense-filter-${k || "all"}`}>{label}</button>)}</div>
        <ExpenseTable rows={data.expenses} can={can} onDecide={onDecide} onDelete={onDelete} />
      </Card>
    </div>
  );
}

// ---------- 5. Expense & Salary Approval ----------
const NEW_PAY = { mode: "Cash", reference: "", paid_on: todayIso(), remarks: "" };
function PaySalary({ salary, onDone, onClose }) {
  const api = useApi();
  const { data: s, error } = useLoad(`/payroll/salaries/${salary.id}`);
  const [form, setForm] = useState(NEW_PAY);
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const cash = form.mode === "Cash";
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), "data-testid": `pay-${k.replace("_", "-")}-input` });
  const pay = async (e) => {
    e.preventDefault();
    const body = new FormData();
    Object.entries(form).forEach(([k, v]) => body.append(k, v));
    if (file) body.append("file", file);
    setBusy(true);
    try { await api("post", `/payroll/salaries/${salary.id}/pay`, body); toast.success(`Salary of ${salary.name} approved and payment recorded`); onDone(); } catch (err) { toast.error(errorText(err)); setBusy(false); }
  };
  const reject = async () => {
    if (!form.remarks.trim()) return toast.error("Write the reason in Approval Remarks to reject this salary");
    try { await api("post", `/payroll/salaries/${salary.id}/reject`, { action: "reject", remarks: form.remarks }); toast.success(`Salary of ${salary.name} rejected`); onDone(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div className="erp-modal" data-testid="pay-dialog"><form className="wide" onSubmit={pay}>
      <header><h2>Salary Approval &amp; Payment</h2><button type="button" className="erp-btn ghost" onClick={onClose} data-testid="pay-close-button">Close</button></header>
      {!s ? <Loading error={error} /> : <>
        <p><b style={{ color: "var(--ink)" }}>{s.name}</b> · {s.employee_no} · {s.designation || s.category} · {monthName(s.month)}</p>
        <div className="pr-att">{[["Days", s.attendance.working_days], ["Present", s.attendance.present], ["Leave", s.attendance.leave], ["Absent", s.absent_days], ["Late", s.attendance.late], ["Attendance", s.attendance.percent == null ? "—" : `${s.attendance.percent}%`]].map(([k, v]) => <div key={k}><span>{k}</span><b>{v}</b></div>)}</div>
        <dl className="pr-sum">{[["Basic Salary", s.basic], ["HRA", s.hra], ["Other Allowances", s.allowances], [`Cut for ${s.absent_days} absent day(s)`, -s.absence_cut], ["PF", -s.pf], ["TDS", -s.tds], ["Other Deductions", -s.other_deductions]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v < 0 ? `− ${money(-v)}` : money(v)}</dd></div>)}
          <div className="net"><dt>Net Salary</dt><dd data-testid="pay-net">{money(s.net)}</dd></div></dl>
        {s.remarks && <p>Remarks: {s.remarks}</p>}
        <h3>Payment &amp; Approval Details</h3>
        <div className="erp-tabs small" role="tablist"><button type="button" role="tab" className={cash ? "on" : ""} onClick={() => setForm({ ...form, mode: "Cash" })} data-testid="pay-mode-cash">Cash Mode</button>
          <button type="button" role="tab" className={cash ? "" : "on"} onClick={() => setForm({ ...form, mode: "NEFT" })} data-testid="pay-mode-bank">NEFT / Cheque</button></div>
        <div className="erp-fields">
          {!cash && <Field label="Instrument Type" required><select {...bind("mode")}><option>NEFT</option><option>Cheque</option><option>UPI</option></select></Field>}
          <Field label={cash ? "Cash Voucher No." : "Transaction / Cheque No."} required><input required minLength={2} maxLength={60} {...bind("reference")} /></Field>
          <Field label={cash ? "Cash Date" : "Transaction Date"} required><input type="date" required max={todayIso()} {...bind("paid_on")} /></Field>
          <Field label={`Upload ${cash ? "Cash Voucher" : "Receipt"} (PDF, JPG, PNG)`}><input type="file" accept={FILES} onChange={(e) => { const f = e.target.files[0]; if (!fileOk(f)) { e.target.value = ""; return; } setFile(f || null); }} data-testid="pay-file-input" /></Field>
          <Field label="Approval Remarks" wide><textarea rows={2} maxLength={500} placeholder="e.g. Salary approved. Payment through NEFT." {...bind("remarks")} /></Field>
        </div>
        <div className="erp-formactions"><button type="button" className="erp-btn uc-off" onClick={reject} data-testid="pay-reject-button"><X size={16} /> Reject</button>
          <button className="erp-btn green" disabled={busy} data-testid="pay-approve-button"><Check size={16} /> {busy ? "Saving…" : "Approve Salary & Record Payment"}</button></div>
      </>}
    </form></div>
  );
}

export function Approvals({ can }) {
  const api = useApi();
  const [what, setWhat] = useState("Pending");
  const salaries = useLoad(`/payroll/salaries?status=${what === "Approved" ? "Paid" : what}`);
  const expenses = useExpenses(what);
  const [paying, setPaying] = useState(null);
  if (!salaries.data || !expenses.data) return <Loading error={salaries.error || expenses.error} />;
  const edit = can("payroll:write");
  return (
    <div data-testid="payroll-approvals">
      <div className="erp-tabs small" role="tablist">{[["Pending", "Pending Approval"], ["Approved", "Approved"], ["Rejected", "Rejected"]].map(([k, label]) => <button key={k} role="tab" className={what === k ? "on" : ""} onClick={() => setWhat(k)} data-testid={`approvals-filter-${k.toLowerCase()}`}>{label}</button>)}</div>
      <Card className="flush" title={`${what === "Approved" ? "Paid" : what} Salaries (${salaries.data.salaries.length})`} icon={Users} testid="approvals-salaries-card">
        {salaries.data.salaries.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="approvals-salary-table"><thead><tr><th>Staff Name</th><th>Department</th><th>Month</th><th>Present / Absent</th><th>Net Salary</th><th>Status</th><th>{what === "Pending" ? "Action" : "Payment"}</th></tr></thead>
          <tbody>{salaries.data.salaries.map((s) => <tr key={s.id} data-testid={`approval-salary-${s.employee_no}-${s.month}`}><td><b>{s.name}</b><small style={{ display: "block", color: "var(--muted)" }}>{s.employee_no}</small></td><td>{s.department || s.category || "—"}</td><td>{monthName(s.month)}</td>
            <td>{s.attendance.present} / {s.absent_days}</td><td><b>{money(s.net)}</b></td><td><StatusBadge status={s.status} /></td>
            <td>{s.status === "Pending" ? (edit ? <button className="erp-btn sm" onClick={() => setPaying(s)} data-testid={`approval-review-${s.employee_no}`}>Review &amp; Pay</button> : "Waiting for the administrator")
              : s.payment ? <>{s.payment.mode} · {s.payment.reference} · {shortDate(s.payment.paid_on)}{s.payment.has_proof && <> · <button className="erp-link" onClick={() => openBlob(api, `/payroll/salaries/${s.id}/proof`)} data-testid={`approval-proof-${s.employee_no}`}>View proof</button></>}</> : s.decision_remarks || "—"}</td></tr>)}</tbody></table></div>
          : <Empty>No {what.toLowerCase()} salaries.</Empty>}
      </Card>
      <Card className="flush" title={`${what} Expenses (${expenses.data.expenses.length})`} icon={ReceiptIcon} testid="approvals-expenses-card"><ExpenseTable rows={expenses.data.expenses} can={can} onDecide={expenses.onDecide} onDelete={expenses.onDelete} /></Card>
      {paying && <PaySalary salary={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); salaries.reload(); }} />}
    </div>
  );
}

// ---------- 6. Monthly Payroll Report + 7. Annual Expense Report ----------
export function PayrollReports() {
  const api = useApi();
  const [month, setMonth] = useState(thisMonth());
  const [dept, setDept] = useState("");
  const [year, setYear] = useState(todayIso().slice(0, 4));
  const monthly = useLoad(`/payroll/reports/monthly?month=${month}&department=${dept}`);
  const annual = useLoad(`/payroll/reports/annual?year=${year}`);
  const years = Array.from({ length: 6 }, (_, i) => String(Number(todayIso().slice(0, 4)) - i));
  const m = monthly.data;
  const a = annual.data;
  return (
    <div className="erp-grid two" data-testid="payroll-reports">
      <Card title="Monthly Payroll Report" icon={BarChart3} testid="monthly-report-card">
        <div className="erp-filters"><input type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} data-testid="monthly-report-month" />
          <select value={dept} onChange={(e) => setDept(e.target.value)} data-testid="monthly-report-dept"><option value="">All departments</option><option>Teaching</option><option>Non-Teaching</option></select></div>
        {!m ? <Loading error={monthly.error} /> : <>
          <div className="erp-kpis pr-mini"><Kpi icon={Users} label="Total Staff" value={m.staff} tone="blue" testid="monthly-kpi-staff" /><Kpi icon={Wallet} label="Total Payroll" value={money(m.payroll)} tone="teal" testid="monthly-kpi-payroll" />
            <Kpi icon={CheckCircle2} label="Paid" value={m.paid} tone="teal" testid="monthly-kpi-paid" /><Kpi icon={Clock} label="Pending" value={m.pending} tone="orange" testid="monthly-kpi-pending" /></div>
          <b className="uc-sub">Payroll Summary (last 6 months)</b>
          {m.trend.some((t) => t.salary) ? <ResponsiveContainer width="100%" height={220}><BarChart data={m.trend} margin={{ left: -8, right: 8, top: 10 }}><XAxis dataKey="label" tickLine={false} axisLine={false} /><YAxis tickFormatter={lakh} tickLine={false} axisLine={false} /><Tooltip formatter={(v) => money(v)} />
            <Bar dataKey="salary" name="Net Salary" fill="#1583d8" radius={[6, 6, 0, 0]} /></BarChart></ResponsiveContainer> : <Empty>No salaries in the last six months.</Empty>}
          <div className="erp-formactions"><button className="erp-btn ghost" onClick={() => save(api, `/payroll/reports/monthly?month=${month}&department=${dept}&fmt=pdf`, `payroll-${month}.pdf`)} data-testid="monthly-report-pdf"><Download size={16} /> Download PDF</button>
            <button className="erp-btn ghost" onClick={() => save(api, `/payroll/reports/monthly?month=${month}&department=${dept}&fmt=xlsx`, `payroll-${month}.xlsx`)} data-testid="monthly-report-xlsx"><FileSpreadsheet size={16} /> Download Excel</button></div>
        </>}
      </Card>
      <Card title="Annual Expense Report" icon={PieIcon} testid="annual-report-card">
        <div className="erp-filters"><select value={year} onChange={(e) => setYear(e.target.value)} data-testid="annual-report-year">{years.map((y) => <option key={y}>{y}</option>)}</select></div>
        {!a ? <Loading error={annual.error} /> : <>
          {a.total ? <div className="pr-pie"><div className="ring"><ResponsiveContainer width="100%" height={210}><PieChart><Pie data={a.by_category} dataKey="amount" nameKey="category" innerRadius={62} outerRadius={92} stroke="none">{a.by_category.map((c, i) => <Cell key={c.category} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip formatter={(v) => money(v)} /></PieChart></ResponsiveContainer>
            <span><b data-testid="annual-total">{money(a.total)}</b><small>Total Expenses</small></span></div>
            <ul>{a.by_category.map((c, i) => <li key={c.category}><i style={{ background: COLORS[i % COLORS.length] }} />{c.category}<b>{c.percent}%</b></li>)}</ul></div>
            : <Empty>No approved expenses in {year}.</Empty>}
          <p className="erp-note">{a.count} approved expenses in {year}. Salaries paid in {year}: <b>{money(a.salaries_paid)}</b> (not part of the expense total).</p>
          <div className="erp-formactions"><button className="erp-btn ghost" onClick={() => save(api, `/payroll/reports/annual?year=${year}&fmt=pdf`, `expenses-${year}.pdf`)} data-testid="annual-report-pdf"><Download size={16} /> Download PDF</button>
            <button className="erp-btn ghost" onClick={() => save(api, `/payroll/reports/annual?year=${year}&fmt=xlsx`, `expenses-${year}.xlsx`)} data-testid="annual-report-xlsx"><FileSpreadsheet size={16} /> Download Excel</button></div>
        </>}
      </Card>
    </div>
  );
}

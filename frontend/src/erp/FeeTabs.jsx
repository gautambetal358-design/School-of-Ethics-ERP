import { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { Download, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { downloadCsv, errorText, money, shortDate, useApi, useLoad } from "@/erp/api";
import { Card, Empty, Field, Loading, ClassOptions } from "@/erp/ui";

export function AllPayments() {
  const { meta, can } = useOutletContext();
  const api = useApi();
  const [f, setF] = useState({ date_from: "", date_to: "", mode: "" });
  const { data, error, reload } = useLoad(`/payments?${new URLSearchParams(f)}`);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const remove = async (p) => {
    if (!window.confirm(`Remove receipt ${p.receipt_no} of ${money(p.amount)}? Its student was deleted. The entry leaves every fee list and total.`)) return;
    try { await api("delete", `/payments/${p.id}/of-deleted-student`); toast.success("Fee entry removed"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <>
      <div className="erp-filters"><input type="date" value={f.date_from} onChange={set("date_from")} data-testid="payments-from-input" /><input type="date" value={f.date_to} onChange={set("date_to")} data-testid="payments-to-input" />
        <select value={f.mode} onChange={set("mode")} data-testid="payments-mode-select"><option value="">All Modes</option>{meta.payment_modes.map((m) => <option key={m}>{m}</option>)}</select>
        {data && <button className="erp-btn ghost" onClick={() => downloadCsv("payments.csv", [["Date", "Receipt", "Student", "Admission No", "Class", "Mode", "Reference", "Amount"], ...data.payments.map((p) => [p.date, p.receipt_no, p.student_name, p.admission_no, p.class_label, p.mode, p.reference, p.amount])])} data-testid="payments-export"><Download size={15} /> Export</button>}</div>
      {!data ? <Loading error={error} /> : <Card className="flush" title={`${data.payments.length} payments · ${money(data.total)}`} testid="all-payments-card">
        {data.payments.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="all-payments-table"><thead><tr><th>Date</th><th>Receipt No.</th><th>Student</th><th>Class</th><th>Mode</th><th>Reference</th><th>Amount</th><th>Receipt</th></tr></thead>
          <tbody>{data.payments.map((p) => <tr key={p.id}><td>{shortDate(p.date)}</td><td>{p.receipt_no}</td><td>{p.orphan ? <span data-testid={`payment-deleted-${p.receipt_no}`}>(deleted)</span> : <Link className="erp-link" to={`/erp/students/${p.student_id}/fees`}>{p.student_name}</Link>}</td><td>{p.class_label}</td><td>{p.mode}</td><td>{p.reference || "—"}</td><td>{money(p.amount)}</td><td><Link className="erp-link" to={`/erp/receipts/${p.id}`}>View</Link>{p.orphan && can("settings:write") && <button className="erp-link" style={{ marginLeft: 12, color: "#e11d48" }} onClick={() => remove(p)} data-testid={`payment-remove-${p.receipt_no}`}><Trash2 size={14} /> Delete</button>}</td></tr>)}</tbody></table></div> : <Empty>No payments for these filters.</Empty>}
      </Card>}
    </>
  );
}

export function PaidStudents() {
  const { data, error } = useLoad("/fees/paid-students");
  if (!data) return <Loading error={error} />;
  return (
    <Card className="flush" title={`${data.length} students have paid their fees in full`} testid="paid-students-card" action={<button className="erp-btn ghost" onClick={() => downloadCsv("paid-students.csv", [["Admission No", "Student", "Class", "Section", "Mobile", "Total Fees", "Paid", "Concession"], ...data.map((s) => [s.admission_no, s.name, s.class_name, s.section, s.mobile, s.total, s.paid, s.concession])])} data-testid="paid-students-export"><Download size={15} /> Export</button>}>
      {data.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="paid-students-table"><thead><tr><th>Admission No.</th><th>Student</th><th>Class</th><th>Total Fees</th><th>Paid</th><th>Concession</th></tr></thead>
        <tbody>{data.map((s) => <tr key={s.id}><td>{s.admission_no}</td><td><Link className="erp-link" to={`/erp/students/${s.id}/fees`}>{s.name}</Link></td><td>{s.class_name} - {s.section}</td><td>{money(s.total)}</td><td>{money(s.paid)}</td><td>{money(s.concession)}</td></tr>)}</tbody></table></div> : <Empty>No student has paid in full yet.</Empty>}
    </Card>
  );
}

export function Receivable() {
  const { meta } = useOutletContext();
  const [className, setClassName] = useState("");
  const [onlyDue, setOnlyDue] = useState(false);
  const { data, error } = useLoad(`/fees/receivable?class_name=${encodeURIComponent(className)}`);
  if (!data) return <Loading error={error} />;
  const rows = data.students.filter((s) => !onlyDue || s.receivable > 0);
  const t = data.totals;
  return (
    <>
      <div className="erp-filters"><select value={className} onChange={(e) => setClassName(e.target.value)} data-testid="receivable-class-filter"><option value="">All Classes</option><ClassOptions meta={meta} /></select>
        <label className="erp-inline" style={{ margin: 0 }}><input type="checkbox" checked={onlyDue} onChange={(e) => setOnlyDue(e.target.checked)} data-testid="receivable-only-due" /> Only students with a balance</label>
        <button className="erp-btn ghost" onClick={() => downloadCsv("receivable-fees.csv", [["Admission No", "Student", "Class", "Section", "Mobile", "Total Fees", "Concession", "Received", "Receivable"], ...rows.map((s) => [s.admission_no, s.name, s.class_name, s.section, s.mobile, s.total, s.concession, s.paid, s.receivable])])} data-testid="receivable-export"><Download size={15} /> Export</button></div>
      <Card className="flush" title={`Total fees ${money(t.total)} · Received ${money(t.paid)} · Concession ${money(t.concession)} · Receivable ${money(t.receivable)}`} testid="receivable-card">
        {rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="receivable-table"><thead><tr><th>#</th><th>Admission No.</th><th>Student</th><th>Class</th><th>Total Fees</th><th>Concession</th><th>Received</th><th>Receivable</th></tr></thead>
          <tbody>{rows.map((s, i) => <tr key={s.id}><td>{i + 1}</td><td>{s.admission_no}</td><td><Link className="erp-link" to={`/erp/students/${s.id}/fees`}>{s.name}</Link></td><td>{s.class_name} - {s.section}</td><td>{money(s.total)}</td><td>{money(s.concession)}</td><td>{money(s.paid)}</td><td><b>{money(s.receivable)}</b></td></tr>)}</tbody></table></div> : <Empty>No students for this filter.</Empty>}
      </Card>
    </>
  );
}

export function Concessions() {
  const { can } = useOutletContext();
  const api = useApi();
  const { data, error, reload } = useLoad("/concessions");
  const [form, setForm] = useState({ admission_no: "", amount: "", reason: "" });
  if (!data) return <Loading error={error} />;
  const bind = (k) => ({ value: form[k], required: true, onChange: (e) => setForm({ ...form, [k]: e.target.value }), "data-testid": `concession-${k.replace("_", "-")}-input` });
  const add = async (e) => { e.preventDefault(); try { await api("post", "/concessions", { ...form, amount: Number(form.amount) }); toast.success("Concession added"); setForm({ admission_no: "", amount: "", reason: "" }); reload(); } catch (err) { toast.error(errorText(err)); } };
  const remove = async (c) => { if (!window.confirm(`Remove the concession for ${c.student_name}?`)) return; try { await api("delete", `/concessions/${c.id}`); reload(); } catch (err) { toast.error(errorText(err)); } };
  const editable = can("concession:write");
  return (
    <>
      {editable ? <Card title="Give a Fee Concession"><form onSubmit={add}><div className="erp-fields five">
        <Field label="Student Admission No." required><input {...bind("admission_no")} /></Field><Field label="Amount (₹)" required><input type="number" min="1" {...bind("amount")} /></Field><Field label="Reason" required wide><input {...bind("reason")} placeholder="e.g. Sibling discount, scholarship" /></Field></div>
        <div className="erp-formactions"><button className="erp-btn" data-testid="concession-add-button">Add Concession</button></div></form></Card> : <p className="erp-note">Only an administrator can give or remove fee concessions.</p>}
      <Card className="flush" title={`Concessions given · ${money(data.reduce((t, c) => t + c.amount, 0))}`} testid="concessions-card">
        {data.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="concessions-table"><thead><tr><th>Date</th><th>Student</th><th>Class</th><th>Amount</th><th>Reason</th><th>Approved By</th>{editable && <th />}</tr></thead>
          <tbody>{data.map((c) => <tr key={c.id}><td>{shortDate(c.date)}</td><td><Link className="erp-link" to={`/erp/students/${c.student_id}/fees`}>{c.student_name}</Link> <small>{c.admission_no}</small></td><td>{c.class_label}</td><td>{money(c.amount)}</td><td className="wrap">{c.reason}</td><td>{c.approved_by}</td>{editable && <td><button className="erp-icon danger" onClick={() => remove(c)} data-testid={`concession-remove-${c.id}`}><Trash2 size={15} /></button></td>}</tr>)}</tbody></table></div> : <Empty>No concessions given yet.</Empty>}
      </Card>
    </>
  );
}

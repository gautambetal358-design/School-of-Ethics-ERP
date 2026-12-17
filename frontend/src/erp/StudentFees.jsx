import { useState } from "react";
import { Link, useNavigate, useOutletContext, useParams } from "react-router-dom";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { BarChart3, CalendarDays, CheckCircle2, Clock, IndianRupee, ListChecks, Receipt as ReceiptIcon, Wallet, X } from "lucide-react";
import { toast } from "sonner";
import { errorText, money, shortDate, todayIso, useApi, useLoad } from "@/erp/api";
import { Badge, Card, Empty, Field, Kpi, Loading, PageHead, Photo } from "@/erp/ui";

const COLORS = ["#3b82f6", "#8b5cf6", "#22b8a7", "#f59e42", "#ec4899", "#06b6d4"];

function CollectFee({ student, outstanding, onClose }) {
  const { meta } = useOutletContext();
  const api = useApi();
  const navigate = useNavigate();
  const [form, setForm] = useState({ amount: outstanding, mode: "Cash", reference: "", date: todayIso(), note: "" });
  const [saving, setSaving] = useState(false);
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }), "data-testid": `payment-${key}-input` });
  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const payment = await api("post", "/payments", { ...form, amount: Number(form.amount), student_id: student.id });
      toast.success(`Payment recorded (${payment.receipt_no})`);
      navigate(`/erp/receipts/${payment.id}`);
    } catch (err) { toast.error(errorText(err)); setSaving(false); }
  };
  return (
    <div className="erp-modal" data-testid="collect-fee-dialog">
      <form onSubmit={submit}>
        <header><h2>Collect Fee</h2><button type="button" className="erp-icon" onClick={onClose} data-testid="collect-fee-close"><X size={18} /></button></header>
        <p>Record a payment received at school from <b>{student.name}</b>. Outstanding balance: <b>{money(outstanding)}</b>. No money is moved online.</p>
        <div className="erp-modes">{meta.payment_modes.map((m) => <button type="button" key={m} className={form.mode === m ? "active" : ""} onClick={() => setForm({ ...form, mode: m })} data-testid={`payment-mode-${m.toLowerCase().replace(" ", "-")}`}>{m}</button>)}</div>
        <div className="erp-fields">
          <Field label="Amount (₹)" required><input type="number" required min="1" max={outstanding} step="1" {...bind("amount")} /></Field>
          <Field label="Payment Date" required><input type="date" required max={todayIso()} {...bind("date")} /></Field>
          <Field label={form.mode === "Cash" ? "Reference (optional)" : "Transaction / Reference No."} wide><input {...bind("reference")} /></Field>
          <Field label="Note" wide><input {...bind("note")} /></Field>
        </div>
        <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={onClose}>Cancel</button><button className="erp-btn" disabled={saving} data-testid="payment-submit-button">{saving ? "Saving…" : "Record Payment"}</button></div>
      </form>
    </div>
  );
}

export default function StudentFees() {
  const { id } = useParams();
  const { data, error } = useLoad(`/students/${id}/profile`);
  const [collecting, setCollecting] = useState(false);
  if (!data) return <Loading error={error} />;
  const { student: s, fees, payments } = data;
  const pct = fees.total ? Math.round((fees.paid * 100) / fees.total) : 0;
  return (
    <div data-testid="erp-student-fees">
      <p className="erp-crumbs"><Link to="/erp/students">Students</Link> › <Link to={`/erp/students/${id}`}>{s.name}</Link> › Fee Details</p>
      <PageHead icon={Wallet} title="Student Fee Details" text="View and manage fee information">
        <button className="erp-btn" disabled={!fees.outstanding} onClick={() => setCollecting(true)} data-testid="make-payment-button"><Wallet size={16} /> Collect Fee</button>
      </PageHead>
      <section className="erp-card erp-profilehead">
        <Photo fileId={s.photo_file_id} name={s.name} size={90} />
        <div><h1>{s.name} <Badge>{s.status}</Badge></h1><p>Roll No. <b>{s.roll_no || "—"}</b> · Class <b>{s.class_name} - {s.section}</b> · {s.admission_no}</p><p>{s.mobile} · {s.address || "No address"}</p></div>
      </section>
      <div className="erp-kpis four">
        <Kpi icon={IndianRupee} label="Total Fees" value={money(fees.total)} testid="fee-kpi-total" />
        <Kpi icon={CheckCircle2} label="Paid Amount" value={money(fees.paid)} hint={`${pct}% paid`} tone="teal" testid="fee-kpi-paid" />
        <Kpi icon={Clock} label="Outstanding" value={money(fees.outstanding)} hint={fees.overdue ? `${money(fees.overdue)} overdue` : ""} tone="orange" testid="fee-kpi-outstanding" />
        <Kpi icon={CalendarDays} label="Next Due Date" value={fees.outstanding ? shortDate(fees.next_due) : "All paid"} tone="blue" testid="fee-kpi-next-due" />
      </div>
      {!fees.total && <div className="erp-banner">No fee structure is set for {s.class_name} yet. An administrator can add it under Fees &amp; Finance → Fee Structure.</div>}
      <div className="erp-grid two">
        <Card title="Fee Breakdown" icon={BarChart3} testid="fee-breakdown">
          {fees.dues.length ? <div className="erp-dist">
            <div className="erp-donut"><ResponsiveContainer width="100%" height={200}><PieChart><Pie data={fees.dues} dataKey="amount" nameKey="name" innerRadius={60} outerRadius={88} paddingAngle={2}>{fees.dues.map((d, i) => <Cell key={d.name} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip formatter={(v) => money(v)} /></PieChart></ResponsiveContainer><div className="erp-donut-center"><b>{money(fees.total)}</b><span>Total</span></div></div>
            <div className="erp-legend wrap">{fees.dues.map((d, i) => <span key={d.name}><i style={{ background: COLORS[i % COLORS.length] }} />{d.name} <b>{money(d.amount)}</b></span>)}</div>
          </div> : <Empty>No fee heads.</Empty>}
        </Card>
        <Card title="Payment History" icon={ReceiptIcon} className="flush" testid="payment-history">
          {payments.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Date</th><th>Receipt No.</th><th>Mode</th><th>Amount</th><th>Receipt</th></tr></thead>
            <tbody>{payments.map((p) => <tr key={p.id} data-testid={`payment-row-${p.receipt_no}`}><td>{shortDate(p.date)}</td><td>{p.receipt_no}</td><td>{p.mode}</td><td>{money(p.amount)}</td><td><Link className="erp-link" to={`/erp/receipts/${p.id}`} data-testid={`receipt-link-${p.receipt_no}`}>View</Link></td></tr>)}</tbody></table></div> : <Empty>No payments recorded yet.</Empty>}
        </Card>
      </div>
      <Card title="Fee Dues Details" icon={ListChecks} className="flush" testid="fee-dues">
        {fees.dues.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Fee Head</th><th>Due Date</th><th>Amount</th><th>Balance</th><th>Status</th></tr></thead>
          <tbody>{fees.dues.map((d) => <tr key={d.name}><td>{d.name}</td><td>{shortDate(d.due_date)}</td><td>{money(d.amount)}</td><td>{money(d.balance)}</td><td><Badge>{d.status}</Badge></td></tr>)}</tbody></table></div> : <Empty>No dues.</Empty>}
      </Card>
      {collecting && <CollectFee student={s} outstanding={fees.outstanding} onClose={() => setCollecting(false)} />}
    </div>
  );
}

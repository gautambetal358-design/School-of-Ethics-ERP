import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { AlertTriangle, CalendarClock, Coins, Download, MessageCircle, Plus, Save, Trash2, TrendingUp, Wallet } from "lucide-react";
import { toast } from "sonner";
import { downloadCsv, errorText, money, shortDate, useApi, useLoad } from "@/erp/api";
import { AllPayments, Concessions, ExpenseLinks, PaidStudents } from "@/erp/FeeTabs";
import { Badge, Card, Empty, Kpi, Loading, PageHead } from "@/erp/ui";

const notice = (r) => `https://wa.me/${r.mobile.replace(/\D/g, "")}?text=${encodeURIComponent(`Dear Parent, this is a reminder from School of Ethics that fees of ₹${Math.round(r.overdue).toLocaleString("en-IN")} for ${r.name} (${r.class_name} - ${r.section}) are overdue. Kindly pay at the school office. Thank you.`)}`;

function Defaulters() {
  const { meta } = useOutletContext();
  const [className, setClassName] = useState("");
  const { data, error } = useLoad(`/fees/overview?class_name=${encodeURIComponent(className)}`);
  if (!data) return <Loading error={error} />;
  const rows = data.defaulters;
  const exportReport = () => downloadCsv("fee-defaulters.csv", [["Student", "Class", "Section", "Mobile", "Overdue", "Total Outstanding", "Days Overdue"], ...rows.map((r) => [r.name, r.class_name, r.section, r.mobile, r.overdue, r.outstanding, r.days])]);
  return (
    <>
      <div className="erp-kpis four">
        <Kpi icon={AlertTriangle} label="Total Defaulters" value={rows.length} hint={data.total_students ? `${Math.round((rows.length * 100) / data.total_students)}% of students` : ""} tone="pink" testid="fees-kpi-defaulters" />
        <Kpi icon={Coins} label="Total Outstanding" value={money(data.total_outstanding)} tone="orange" testid="fees-kpi-outstanding" />
        <Kpi icon={CalendarClock} label="Overdue > 30 Days" value={data.overdue_30} tone="teal" testid="fees-kpi-overdue30" />
        <Kpi icon={TrendingUp} label="Collected This Month" value={money(data.collected_this_month)} tone="blue" testid="fees-kpi-month" />
      </div>
      <Card title="Fee Defaulters Report" icon={AlertTriangle} className="flush" testid="defaulters-card" action={<span className="erp-inline">
        <select value={className} onChange={(e) => setClassName(e.target.value)} data-testid="defaulters-class-filter"><option value="">All Classes</option>{meta.classes.map((c) => <option key={c}>{c}</option>)}</select>
        <button className="erp-btn ghost" onClick={exportReport} data-testid="defaulters-export-button"><Download size={15} /> Export</button></span>}>
        {rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="defaulters-table"><thead><tr><th>#</th><th>Student Name</th><th>Class</th><th>Overdue (₹)</th><th>Due Since</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>{rows.map((r, i) => <tr key={r.id}><td>{i + 1}</td><td><Link className="erp-link" to={`/erp/students/${r.id}/fees`}>{r.name}</Link></td><td>{r.class_name} - {r.section}</td><td>{money(r.overdue)}</td><td>{r.days} days</td><td><Badge>Overdue</Badge></td>
            <td><a className="erp-link" href={notice(r)} target="_blank" rel="noreferrer" data-testid={`send-notice-${r.id}`}><MessageCircle size={14} /> Send Notice</a></td></tr>)}</tbody></table></div> : <Empty>No overdue fees. </Empty>}
      </Card>
      <Card title="Recent Payments" icon={Wallet} className="flush" testid="recent-payments">
        {data.recent_payments.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Date</th><th>Receipt No.</th><th>Student</th><th>Mode</th><th>Amount</th><th>Receipt</th></tr></thead>
          <tbody>{data.recent_payments.map((p) => <tr key={p.id}><td>{shortDate(p.date)}</td><td>{p.receipt_no}</td><td>{p.student_name}</td><td>{p.mode}</td><td>{money(p.amount)}</td><td><Link className="erp-link" to={`/erp/receipts/${p.id}`}>View</Link></td></tr>)}</tbody></table></div> : <Empty>No payments yet.</Empty>}
      </Card>
    </>
  );
}

function Structure() {
  const { can } = useOutletContext();
  const api = useApi();
  const { data, error, reload } = useLoad("/fee-structures");
  const [selected, setSelected] = useState("Class 1");
  const [draft, setDraft] = useState(null);
  const editable = can("feestructure:write");
  useEffect(() => {
    const found = data?.find((s) => s.class_name === selected);
    if (found) setDraft({ academic_year: found.academic_year || "2026-27", heads: found.heads.map((h) => ({ ...h })) });
  }, [data, selected]);
  if (!data || !draft) return <Loading error={error} />;
  const setHead = (i, key, value) => setDraft({ ...draft, heads: draft.heads.map((h, n) => (n === i ? { ...h, [key]: value } : h)) });
  const save = async () => {
    try {
      await api("put", `/fee-structures/${encodeURIComponent(selected)}`, { ...draft, heads: draft.heads.map((h) => ({ ...h, amount: Number(h.amount) })) });
      toast.success(`Fee structure saved for ${selected}`); reload();
    } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div className="erp-structure">
      <Card title="Classes"><div className="erp-classlist">{data.map((s) => <button key={s.class_name} className={s.class_name === selected ? "active" : ""} onClick={() => setSelected(s.class_name)} data-testid={`structure-class-${s.class_name.replace(/[ .]+/g, "-")}`}>{s.class_name}</button>)}</div></Card>
      <Card title={`${selected} – Fee Structure`} className="flush" testid="fee-structure-card" action={editable && <button className="erp-btn ghost" onClick={() => setDraft({ ...draft, heads: [...draft.heads, { name: "", amount: "", due_date: "", description: "" }] })} data-testid="structure-add-head"><Plus size={15} /> Add Fee Head</button>}>
        {!editable && <p className="erp-note">Only an administrator can change the fee structure.</p>}
        <div className="erp-inline pad"><label>Academic Year <input value={draft.academic_year} disabled={!editable} onChange={(e) => setDraft({ ...draft, academic_year: e.target.value })} data-testid="structure-year-input" /></label></div>
        <div className="erp-table-wrap"><table className="erp-table inputs"><thead><tr><th>Fee Head</th><th>Amount (₹)</th><th>Due Date</th><th>Description</th><th /></tr></thead>
          <tbody>{draft.heads.map((h, i) => <tr key={i}>
            <td><input value={h.name} disabled={!editable} onChange={(e) => setHead(i, "name", e.target.value)} data-testid={`structure-head-name-${i}`} /></td>
            <td><input type="number" min="1" value={h.amount} disabled={!editable} onChange={(e) => setHead(i, "amount", e.target.value)} data-testid={`structure-head-amount-${i}`} /></td>
            <td><input type="date" value={h.due_date} disabled={!editable} onChange={(e) => setHead(i, "due_date", e.target.value)} data-testid={`structure-head-due-${i}`} /></td>
            <td><input value={h.description} disabled={!editable} onChange={(e) => setHead(i, "description", e.target.value)} /></td>
            <td>{editable && <button className="erp-icon danger" onClick={() => setDraft({ ...draft, heads: draft.heads.filter((_, n) => n !== i) })} data-testid={`structure-head-remove-${i}`}><Trash2 size={15} /></button>}</td></tr>)}</tbody></table></div>
        <div className="erp-formactions pad"><b data-testid="structure-total">Total Amount: {money(draft.heads.reduce((t, h) => t + Number(h.amount || 0), 0))}</b>{editable && <button className="erp-btn" onClick={save} data-testid="structure-save-button"><Save size={15} /> Update Structure</button>}</div>
      </Card>
    </div>
  );
}

function Reminders() {
  const { data, error } = useLoad("/fee-reminders");
  if (!data) return <Loading error={error} />;
  return (
    <>
      <p className="erp-note" data-testid="reminders-note">Every morning at 9:00 am, parents are emailed a reminder {data.days_before} days before a fee head falls due, if that fee is still unpaid. Only students with a parent email on their record get it: currently <b>{data.students_with_email} of {data.students_total}</b> students. Add the email on the student's form to include them.</p>
      <Card title="Reminder Emails Sent" icon={MessageCircle} className="flush" testid="reminders-card">
        {data.reminders.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Sent On</th><th>Student</th><th>Email</th><th>Fee Head</th><th>Due Date</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>{data.reminders.map((r) => <tr key={r.student_id + r.head + r.due_date}><td>{shortDate(r.created_at)}</td><td>{r.student_name}</td><td>{r.email}</td><td>{r.head}</td><td>{shortDate(r.due_date)}</td><td>{money(r.amount)}</td><td><Badge>{r.status === "sent" ? "Sent" : r.status === "failed" ? "Failed" : "Sending"}</Badge></td></tr>)}</tbody></table></div> : <Empty>No reminder emails have been sent yet.</Empty>}
      </Card>
    </>
  );
}

export default function Fees() {
  const [tab, setTab] = useState("defaulters");
  return (
    <div data-testid="erp-fees">
      <PageHead icon={Wallet} title="Fees & Finance" text="Outstanding fees, payments and class-wise fee structure" />
      <p className="erp-note">To collect a fee, open a student from the Students page (or a name below) and choose “Collect Fee”.</p>
      <div className="erp-tabs"><button className={tab === "defaulters" ? "active" : ""} onClick={() => setTab("defaulters")} data-testid="fees-tab-defaulters">Defaulters &amp; Payments</button><button className={tab === "structure" ? "active" : ""} onClick={() => setTab("structure")} data-testid="fees-tab-structure">Fee Structure</button><button className={tab === "reminders" ? "active" : ""} onClick={() => setTab("reminders")} data-testid="fees-tab-reminders">Reminder Emails</button>{[["payments", "All Payments"], ["paid", "Paid Students"], ["expenses", "Expenses & Salary"], ["concessions", "Fee Concessions"]].map(([k, label]) => <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)} data-testid={`fees-tab-${k}`}>{label}</button>)}</div>
      {{ defaulters: <Defaulters />, structure: <Structure />, reminders: <Reminders />, payments: <AllPayments />, paid: <PaidStudents />, expenses: <ExpenseLinks />, concessions: <Concessions /> }[tab]}
    </div>
  );
}

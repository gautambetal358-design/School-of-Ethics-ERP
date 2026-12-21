import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { CheckCircle2, Printer, Search, Wallet } from "lucide-react";
import { toast } from "sonner";
import { errorText, money, shortDate, useApi, useLoad } from "@/erp/api";
import { BlobImg } from "@/erp/AppCommon";
import { Card, ClassOptions, Empty, Field, Loading, PageHead, SchoolHead } from "@/erp/ui";

const REF = { UPI: "UPI Reference No.", Cheque: "Cheque No." };

function Receipt({ r, onClose }) {
  const { payment: p, student: s, fees } = r;
  return (
    <div data-testid="collect-receipt">
      <div className="erp-inline no-print" style={{ marginBottom: 14 }}><button className="erp-btn ghost" onClick={onClose} data-testid="collect-receipt-back">← Collect another</button>
        <button className="erp-btn" onClick={() => window.print()} data-testid="collect-receipt-print"><Printer size={16} /> Print / Save as PDF</button></div>
      <section className="erp-receipt">
        <SchoolHead />
        <h3>FEE RECEIPT</h3>
        <div className="erp-receipt-meta">{[["Receipt No.", p.receipt_no], ["Date", shortDate(p.date)], ["Student", s.name], ["Admission No.", s.admission_no || "—"], ["Class", `${s.class_name} - ${s.section}`], ["Roll No.", s.roll_no || "—"],
          ["Payment Mode", p.mode], ["Reference", p.reference || "—"], ["Collected By", p.collected_by], ["Academic Year", r.academic_year]].map(([a, b]) => <div key={a}><span>{a}</span><b>{b}</b></div>)}</div>
        <table><tbody><tr><td>Amount received</td><td data-testid="collect-receipt-amount">{money(p.amount)}</td></tr><tr><td>Total paid this year</td><td>{money(fees.paid)}</td></tr><tr className="total"><td>Balance outstanding</td><td data-testid="collect-receipt-balance">{money(fees.outstanding)}</td></tr></tbody></table>
        <p className="erp-receipt-ok"><CheckCircle2 size={18} /> Payment received with thanks.</p>
        <footer><span>Parent's Signature</span><span>Received by: {p.collected_by}</span></footer>
      </section>
    </div>
  );
}

function Collect({ student, modes, onDone, onCancel }) {
  const api = useApi();
  const [form, setForm] = useState({ amount: "", mode: "Cash", reference: "", note: "" });
  const [busy, setBusy] = useState(false);
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), "data-testid": `collect-${k}-input` });
  const save = async (e) => {
    e.preventDefault();
    if (!window.confirm(`Save ${money(Number(form.amount))} received by ${form.mode} from ${student.name}? It cannot be changed afterwards.`)) return;
    setBusy(true);
    try { onDone(await api("post", "/app/fee-collect", { student_id: student.id, amount: Number(form.amount), mode: form.mode, reference: form.mode === "Cash" ? "" : form.reference, note: form.note })); } catch (err) { toast.error(errorText(err)); setBusy(false); }
  };
  return (
    <Card title="Collect Payment" icon={Wallet} testid="collect-form-card"><form onSubmit={save}>
      <div className="ap-profile"><BlobImg path={student.photo_file_id ? `/app/student-photo/${student.id}` : ""} name={student.name} className="lg" /><div><h1>{student.name}</h1><p>{student.class_name} - {student.section} · Roll {student.roll_no || "—"}</p><p>Father: {student.father_name || "—"}</p></div></div>
      <dl className="erp-dl" style={{ marginTop: 0 }}><div><dt>Total Fees</dt><dd>{money(student.total)}</dd></div><div><dt>Paid</dt><dd>{money(student.paid)}</dd></div><div><dt>Balance Due</dt><dd data-testid="collect-outstanding"><b>{money(student.outstanding)}</b></dd></div></dl>
      <div className="erp-fields">
        <Field label="Amount Received (₹)" required><input type="number" required min={1} max={student.outstanding} step="1" {...bind("amount")} /></Field>
        <Field label="Payment Mode" required><select {...bind("mode")}>{modes.map((m) => <option key={m}>{m}</option>)}</select></Field>
        {form.mode !== "Cash" && <Field label={REF[form.mode]} required><input required minLength={3} maxLength={80} {...bind("reference")} /></Field>}
        <Field label="Note (optional)"><input maxLength={200} {...bind("note")} /></Field>
      </div>
      <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={onCancel} data-testid="collect-cancel-button">Cancel</button><button className="erp-btn green" disabled={busy} data-testid="collect-save-button"><CheckCircle2 size={16} /> {busy ? "Saving…" : "Save Payment & Show Receipt"}</button></div>
    </form></Card>
  );
}

// Teacher phone app: find any student of the school, see the dues and record a fee payment with a receipt.
export default function FeeCollect() {
  const { meta } = useOutletContext();
  const api = useApi();
  const [typed, setTyped] = useState("");
  const [find, setFind] = useState({ q: "", class_name: "" });
  const { data, error, reload } = useLoad(`/app/fee-students?${new URLSearchParams(find)}`);
  const [student, setStudent] = useState(null);
  const [receipt, setReceipt] = useState(null);
  if (receipt) return <Receipt r={receipt} onClose={() => { setReceipt(null); setStudent(null); reload(); }} />;
  const reopen = async (id) => { try { setReceipt(await api("get", `/app/fee-receipt/${id}`)); } catch (err) { toast.error(errorText(err)); } };
  return (
    <div className="ap-screen" data-testid="fee-collect">
      <PageHead icon={Wallet} title="Collect Fees" text="Find a student, see the balance and record the payment" />
      {student ? <Collect student={student} modes={data?.modes || ["Cash"]} onCancel={() => setStudent(null)} onDone={setReceipt} /> : <>
        <form className="erp-filters" onSubmit={(e) => { e.preventDefault(); setFind({ ...find, q: typed.trim() }); }}>
          <div className="erp-search"><Search size={18} /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Name, admission no. or mobile…" data-testid="collect-search-input" /></div>
          <select value={find.class_name} onChange={(e) => setFind({ ...find, class_name: e.target.value })} data-testid="collect-class-select"><option value="">All classes</option><ClassOptions meta={meta} /></select>
          <button className="erp-btn" data-testid="collect-search-button">Search</button>
        </form>
        {!data ? <Loading error={error} /> : <>
          <Card className="flush" title="Students" testid="collect-students-card">
            {data.students.length ? <ul className="ap-rows">{data.students.map((s) => <li key={s.id} data-testid={`collect-student-${s.admission_no}`}>
              <BlobImg path={s.photo_file_id ? `/app/student-photo/${s.id}` : ""} name={s.name} />
              <span><b>{s.name}</b><small>{s.class_name} - {s.section} · Roll {s.roll_no || "—"} · Due {money(s.outstanding)}</small></span>
              {s.outstanding > 0 ? <button className="erp-btn sm" onClick={() => setStudent(s)} data-testid={`collect-open-${s.admission_no}`}>Collect</button> : <em className="erp-badge active">Paid</em>}</li>)}</ul>
              : <Empty>{find.q.length >= 2 || find.class_name ? "No students found." : "Type a name (at least 2 letters) or choose a class to see the students."}</Empty>}
          </Card>
          <Card className="flush" title={`Collected by me today · ${money(data.today_total)}`} testid="collect-today-card">
            {data.today.length ? <ul className="ap-rows">{data.today.map((p) => <li key={p.id}><span><b>{p.student_name}</b><small>{p.receipt_no} · {p.mode}</small></span><b>{money(p.amount)}</b>
              <button className="erp-btn ghost sm" onClick={() => reopen(p.id)} data-testid={`collect-receipt-${p.receipt_no}`}>Receipt</button></li>)}</ul> : <Empty>No payments collected today.</Empty>}
          </Card></>}
      </>}
    </div>
  );
}

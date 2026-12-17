import { Link, useParams } from "react-router-dom";
import { CheckCircle2, GraduationCap, Printer, Receipt as ReceiptIcon } from "lucide-react";
import { money, shortDate, useLoad } from "@/erp/api";
import { Loading, PageHead } from "@/erp/ui";

export default function Receipt() {
  const { id } = useParams();
  const { data, error } = useLoad(`/payments/${id}`);
  if (!data) return <Loading error={error} />;
  const { payment: p, student: s, fees } = data;
  return (
    <div data-testid="erp-receipt">
      <p className="erp-crumbs no-print"><Link to="/erp/fees">Fees &amp; Finance</Link> › <Link to={`/erp/students/${s.id}/fees`}>{s.name}</Link> › Fee Receipt</p>
      <div className="no-print">
        <PageHead icon={ReceiptIcon} title="Fee Receipt" text="Print this receipt or save it as a PDF from the print window">
          <button className="erp-btn" onClick={() => window.print()} data-testid="receipt-print-button"><Printer size={16} /> Print / Save PDF</button>
        </PageHead>
      </div>
      <section className="erp-receipt" data-testid="receipt-paper">
        <header><GraduationCap size={40} /><div><h2>School of Ethics</h2><p>S.R.105/2, Kapasi Road, Kangaon, Th. Hinganghat, Dist. Wardha - 442304</p><p>+91 94047 05804 · info@schoolofethics.in</p></div></header>
        <h3>FEE RECEIPT</h3>
        <div className="erp-receipt-meta">
          <div><span>Receipt No.</span><b data-testid="receipt-number">{p.receipt_no}</b></div><div><span>Date</span><b>{shortDate(p.date)}</b></div>
          <div><span>Student Name</span><b>{s.name}</b></div><div><span>Admission No.</span><b>{s.admission_no}</b></div>
          <div><span>Class</span><b>{s.class_name} - {s.section}</b></div><div><span>Roll No.</span><b>{s.roll_no || "—"}</b></div>
          <div><span>Payment Mode</span><b>{p.mode}</b></div><div><span>Reference</span><b>{p.reference || "—"}</b></div>
        </div>
        <table>
          <thead><tr><th>Particulars</th><th>Amount (₹)</th></tr></thead>
          <tbody>
            <tr><td>Fee payment received{p.note ? ` — ${p.note}` : ""}</td><td>{money(p.amount)}</td></tr>
            <tr className="total"><td>Total Paid (this receipt)</td><td data-testid="receipt-amount">{money(p.amount)}</td></tr>
          </tbody>
        </table>
        <div className="erp-receipt-meta">
          <div><span>Total fees for the year</span><b>{money(fees.total)}</b></div><div><span>Paid so far</span><b>{money(fees.paid)}</b></div>
          <div><span>Balance outstanding</span><b>{money(fees.outstanding)}</b></div><div><span>Received by</span><b>{p.collected_by || "—"}</b></div>
        </div>
        <p className="erp-receipt-ok"><CheckCircle2 size={18} /> Payment received. Thank you!</p>
        <footer><span>www.schoolofethics.in</span><span>Authorised Signatory</span></footer>
      </section>
    </div>
  );
}

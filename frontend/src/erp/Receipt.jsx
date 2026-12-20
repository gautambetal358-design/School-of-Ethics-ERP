import { Link, useParams } from "react-router-dom";
import { Printer, Receipt as ReceiptIcon } from "lucide-react";
import { money, shortDate, useLoad } from "@/erp/api";
import { Loading, PageHead, ReceiptHead } from "@/erp/ui";

const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const below100 = (n) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`);
const below1000 = (n) => `${n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? " " : ""}` : ""}${below100(n % 100)}`;
// Indian numbering: crore, lakh, thousand.
export const rupeesInWords = (amount) => {
  let n = Math.round(amount || 0);
  if (!n) return "Zero";
  const parts = [];
  for (const [size, name] of [[10000000, "Crore"], [100000, "Lakh"], [1000, "Thousand"]]) {
    if (n >= size) { parts.push(`${below1000(Math.floor(n / size))} ${name}`); n %= size; }
  }
  if (n) parts.push(below1000(n));
  return parts.join(" ");
};

const Pair = ({ a, av, b, bv }) => <><span>{a}</span><b>: {av || "-"}</b><span>{b}</span><b>: {bv || "-"}</b></>;

function FeeCopy({ p, s, fees, year, label }) {
  const office = label === "Office Copy";
  return (
    <section className="erp-adm" data-testid={`fee-receipt-${label.split(" ")[0].toLowerCase()}-copy`}>
      <div className="erp-adm-tag">[{label}]</div>
      <ReceiptHead />
      <h3>Fee Receipt</h3>
      <div className="erp-adm-line"><b>Receipt No : <span data-testid={office ? "receipt-number" : undefined}>{p.receipt_no}</span></b><b>Mobile No. : {s.mobile || "-"}</b><b>Date : {shortDate(p.date)}</b></div>
      <div className="erp-adm-body">
        <p>Received with thanks from <b>{s.name}</b>, Registration No <b>{s.admission_no}</b>, class <b>{s.class_name}</b> division <b>{s.section}</b>, Roll No <b>{s.roll_no || "-"}</b>, for academic year <b>{year}</b>.</p>
      </div>
      <table className="erp-adm-table">
        <thead><tr><th>Sr.</th><th>Particulars</th><th>Amount (₹)</th></tr></thead>
        <tbody>
          <tr><td>1</td><td>Fee payment received{p.note ? ` — ${p.note}` : ""}</td><td>{money(p.amount)}</td></tr>
          <tr className="total"><td colSpan={2}>Total Paid (this receipt)</td><td data-testid={office ? "receipt-amount" : undefined}>{money(p.amount)}</td></tr>
        </tbody>
      </table>
      <div className="erp-adm-body">
        <p>Amount in words : <b>Rupees {rupeesInWords(p.amount)} Only</b></p>
        <div className="erp-adm-grid">
          <Pair a="Payment Mode" av={p.mode} b="Reference No." bv={p.reference} />
          <Pair a="Total Fees" av={money(fees.total)} b="Paid So Far" bv={money(fees.paid)} />
          <Pair a="Concession" av={fees.concession ? money(fees.concession) : ""} b="Balance" bv={money(fees.outstanding)} />
          <Pair a="Received By" av={p.collected_by} b="" bv=" " />
        </div>
      </div>
      <footer><span>Cashier's Sign</span><span>Parent Sign / Student Sign</span></footer>
    </section>
  );
}

export default function Receipt() {
  const { id } = useParams();
  const { data, error } = useLoad(`/payments/${id}`);
  const { data: settings } = useLoad("/settings");
  if (!data || !settings) return <Loading error={error} />;
  const { payment: p, student: s, fees } = data;
  const copy = { p, s, fees, year: data.academic_year || settings.academic_year };
  return (
    <div data-testid="erp-receipt">
      <p className="erp-crumbs no-print"><Link to="/erp/fees">Fees &amp; Finance</Link> › <Link to={`/erp/students/${s.id}/fees`}>{s.name}</Link> › Fee Receipt</p>
      <div className="no-print">
        <PageHead icon={ReceiptIcon} title="Fee Receipt" text="Office copy and student copy. Print it, or save it as a PDF from the print window">
          <button className="erp-btn" onClick={() => window.print()} data-testid="receipt-print-button"><Printer size={16} /> Print / Save PDF</button>
        </PageHead>
      </div>
      <div className="erp-adm-pair" data-testid="receipt-paper">
        <FeeCopy {...copy} label="Office Copy" />
        <FeeCopy {...copy} label="Student Copy" />
      </div>
    </div>
  );
}

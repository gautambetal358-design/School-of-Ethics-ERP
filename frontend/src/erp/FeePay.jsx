import { useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import { Building2, CreditCard } from "lucide-react";
import { money } from "@/erp/api";

// Pay Now on the parent's Fees screen: the school chose no online gateway, so it shows the UPI QR and how to pay at the office.
export function PayNow({ amount, pay }) {
  const [open, setOpen] = useState(false);
  const upi = pay.upi_id ? `upi://pay?pa=${encodeURIComponent(pay.upi_id)}&pn=${encodeURIComponent(pay.upi_name || "School of Ethics")}&am=${amount}&cu=INR&tn=${encodeURIComponent("School fees")}` : "";
  return (
    <div className="ap-pay" data-testid="parent-pay">
      <button className="erp-btn red ap-wide" onClick={() => setOpen(!open)} data-testid="parent-pay-now-button"><CreditCard size={18} /> Pay Now {money(amount)}</button>
      {open && (
        <div className="ap-payinfo" data-testid="parent-pay-info">
          <p><b>Fees are paid directly to the school.</b> Your receipt appears here once the office records the payment.</p>
          {upi && <div className="ap-upi"><QRCodeSVG value={upi} size={150} /><div><b>Pay by UPI</b><span>{pay.upi_id}</span><a className="erp-btn ghost sm" href={upi} data-testid="parent-pay-upi-link">Open UPI app</a><small>After paying, show the UPI reference at the school office to get your receipt.</small></div></div>}
          <p><Building2 size={16} /> <b>Pay at the school office</b> by cash, card or UPI and collect the printed receipt. Phone: +91 94047 05804</p>
        </div>)}
    </div>
  );
}

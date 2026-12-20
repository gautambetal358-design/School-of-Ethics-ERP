import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { User } from "lucide-react";
import { useFileUrl } from "@/erp/api";

// On the teacher's phone app the page title is shown in the top bar (slot #ap-page-title), like a native app screen.
export const PageHead = ({ icon: Icon, title, text, children }) => {
  const [slot, setSlot] = useState(null);
  useEffect(() => setSlot(document.getElementById("ap-page-title")), []);
  return (
    <div className="erp-pagehead">
      <div className="erp-pagehead-icon"><Icon size={26} /></div>
      <div className="erp-pagehead-text"><h1 data-testid="erp-page-title">{title}</h1><p>{text}</p></div>
      <div className="erp-pagehead-actions">{children}</div>
      {slot && createPortal(title, slot)}
    </div>
  );
};

// Class choices grouped by school section (Pre-Primary, Primary…). `only` limits them, e.g. to a teacher's own classes.
export const ClassOptions = ({ meta, only }) => (meta.class_groups || []).map((g) => {
  const list = g.classes.filter((c) => !only || only.includes(c));
  return list.length ? <optgroup key={g.name} label={g.name}>{list.map((c) => <option key={c}>{c}</option>)}</optgroup> : null;
});

export const Kpi = ({ icon: Icon, label, value, tone = "purple", hint, testid }) => (
  <div className={`erp-kpi ${tone}`} data-testid={testid}>
    <div className="erp-kpi-icon"><Icon size={22} /></div>
    <div><span>{label}</span><b>{value}</b>{hint && <small>{hint}</small>}</div>
  </div>
);

export const Card = ({ title, icon: Icon, action, children, className = "", testid }) => (
  <section className={`erp-card ${className}`} data-testid={testid}>
    {title && <header>{Icon && <Icon size={18} />}<h2>{title}</h2><div>{action}</div></header>}
    {children}
  </section>
);

export const Badge = ({ children }) => <span className={`erp-badge ${String(children).toLowerCase().replace(/\s+/g, "-")}`}>{children}</span>;

export const Field = ({ label, required, children, wide }) => (
  <label className={`erp-field${wide ? " wide" : ""}`}>
    <span>{label}{required && <i> *</i>}</span>
    {children}
  </label>
);

// `lazy` loads the picture only when the row scrolls into view (long lists).
export function Photo({ fileId, name, size = 96, lazy = false }) {
  const box = useRef(null);
  const [seen, setSeen] = useState(!lazy);
  useEffect(() => {
    if (seen || !box.current) return undefined;
    const watch = new IntersectionObserver(([e]) => e.isIntersecting && setSeen(true), { rootMargin: "200px" });
    watch.observe(box.current);
    return () => watch.disconnect();
  }, [seen]);
  const url = useFileUrl(seen ? fileId : "");
  const [broken, setBroken] = useState(false);
  const initials = (name || "").split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div ref={box} className={`erp-photo${lazy ? " round" : ""}`} style={{ width: size, height: size, fontSize: size / 2.8 }}>
      {url && !broken ? <img src={url} alt="" onError={() => setBroken(true)} /> : initials || <User size={size / 2} />}
    </div>
  );
}

export const Loading = ({ error }) => <p className={`erp-loading${error ? " error" : ""}`} data-testid="erp-loading">{error || "Loading…"}</p>;
export const Empty = ({ children }) => <p className="erp-empty">{children}</p>;

export const LOGO = "https://customer-assets-4nw71qhi.emergentagent.net/job_school-of-ethics--5xzac5iv/artifacts/f7d7fa5f2a8dae63_Screenshot%202026-03-12%20at%2011.08.05%E2%80%AFAM.png";

// Heading for printed papers (report card, salary slip, voucher, certificate without a letterhead).
export const SchoolHead = () => (
  <header className="erp-schoolhead" data-testid="school-head"><img src={LOGO} alt="School of Ethics" /><div><p>S.R.105/2, Kapasi Road, Kangaon, Th. Hinganghat, Dist. Wardha - 442304</p><p>+91 94047 05804 · info@schoolofethics.in</p></div></header>
);

// Heading used on the admission receipt and the fee receipt (office + student copy).
export const ReceiptHead = () => (
  <header><div className="top"><span>इमेल: school.ethics358@gmail.com</span><span>नोंदणी क्र. : २७०८०४०४६००१ (पूर्व-प्राथ.)</span></div>
    <img src={LOGO} alt="School of Ethics" /><small>श्री शिव शक्ती एज्युकेशन सोसायटी, नागपूर</small><small>प्लॉट नं. १, सर्व नं.१०५/२, कानगांव, तह.हिंगणघाट, जि.वर्धा-४४२१०१</small></header>
);

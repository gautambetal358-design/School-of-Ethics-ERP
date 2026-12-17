import { useState } from "react";
import { User } from "lucide-react";
import { useFileUrl } from "@/erp/api";

export const PageHead = ({ icon: Icon, title, text, children }) => (
  <div className="erp-pagehead">
    <div className="erp-pagehead-icon"><Icon size={26} /></div>
    <div className="erp-pagehead-text"><h1 data-testid="erp-page-title">{title}</h1><p>{text}</p></div>
    <div className="erp-pagehead-actions">{children}</div>
  </div>
);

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

export function Photo({ fileId, name, size = 96 }) {
  const url = useFileUrl(fileId);
  const [broken, setBroken] = useState(false);
  const initials = (name || "").split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="erp-photo" style={{ width: size, height: size, fontSize: size / 2.8 }}>
      {url && !broken ? <img src={url} alt="" onError={() => setBroken(true)} /> : initials || <User size={size / 2} />}
    </div>
  );
}

export const Loading = ({ error }) => <p className={`erp-loading${error ? " error" : ""}`} data-testid="erp-loading">{error || "Loading…"}</p>;
export const Empty = ({ children }) => <p className="erp-empty">{children}</p>;

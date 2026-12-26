import { useState } from "react";
import { Link, useOutletContext, useParams } from "react-router-dom";
import { Printer, Download, LayoutGrid, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { downloadCsv, errorText, money, shortDate, useApi, useLoad } from "@/erp/api";
import { Badge, Card, Empty, Field, Loading, PageHead } from "@/erp/ui";

const show = (f, v) => (v === "" || v == null ? "—" : f.type === "money" ? money(v) : f.type === "date" ? shortDate(v) : f.type === "select" && f.name === "status" ? <Badge>{v}</Badge> : String(v));

// All modules, grouped.
export function Modules() {
  const { can } = useOutletContext();
  const { data: loaded, error } = useLoad(can("register:read") ? "/registers" : "");
  if (!loaded && can("register:read")) return <Loading error={error} />;
  const hiddenModules = new Set(["transfers", "timetable", "vehicles", "routes"]);
const data = (loaded || []).filter((module) => !hiddenModules.has(module.key));
  const groups = [...new Set(data.map((m) => m.group))];
  const system = [
  can("marks:read") && ["/erp/exams", "Examinations", "Manage examinations and student results", "examinations"],
can("fee:read") && ["/erp/fees", "Fees & Finance", "Fee structures, payments and student balances", "fees"],
(can("field:work") || can("field:report")) && ["/erp/field", "Survey & Mobilization", "Field surveys and mobilization work", "field"],
can("transport:read") && ["/erp/van-tracking", "Van Tracking", "Track school vehicles", "van-tracking"],
].filter(Boolean);
  return (
    <div data-testid="erp-modules">
      <PageHead icon={LayoutGrid} title="More Modules" text="Additional school registers, reports, user control and settings" />
      {system.length > 0 && <section className="erp-modgroup"><h2>System</h2>
        <div className="erp-modgrid">{system.map(([to, title, text, key]) => <Link key={to} to={to} className="erp-modcard" data-testid={`module-${key}`}><b>{title}</b><span>{text}</span></Link>)}</div></section>}
      {groups.map((g) => (
        <section key={g} className="erp-modgroup"><h2>{g}</h2>
          <div className="erp-modgrid">{data.filter((m) => m.group === g).map((m) => (
            <Link key={m.key} to={`/erp/r/${m.key}`} className="erp-modcard" data-testid={`module-${m.key}`}><b>{m.title}</b><span>{m.description}</span><small>{m.count} record{m.count === 1 ? "" : "s"}</small></Link>
          ))}</div>
        </section>
      ))}
    </div>
  );
}

function RecordDialog({ reg, row, onClose, onSaved }) {
  const api = useApi();
  const [form, setForm] = useState(row || Object.fromEntries(reg.fields.map((f) => [f.name, f.type === "select" && f.required ? f.options[0] : ""])));
  const [saving, setSaving] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try { await (row ? api("put", `/registers/${reg.key}/${row.id}`, form) : api("post", `/registers/${reg.key}`, form)); toast.success("Saved"); onSaved(); } catch (err) { toast.error(errorText(err)); setSaving(false); }
  };
  const input = (f) => {
    const props = { value: form[f.name] ?? "", required: f.required, onChange: (e) => setForm({ ...form, [f.name]: e.target.value }), "data-testid": `record-${f.name}-input` };
    if (f.type === "select") return <select {...props}>{!f.required && <option value="">—</option>}{f.options.map((o) => <option key={o}>{o}</option>)}</select>;
    return <input {...props} type={{ number: "number", money: "number", date: "date", time: "time" }[f.type] || "text"} min={f.type === "number" || f.type === "money" ? 0 : undefined} step="any" />;
  };
  return (
    <div className="erp-modal" data-testid="record-dialog">
      <form className="wide" onSubmit={submit}>
        <header><h2>{row ? "Edit" : "Add"} – {reg.title}</h2><button type="button" className="erp-icon" onClick={onClose} data-testid="record-dialog-close"><X size={18} /></button></header>
        <div className="erp-fields" style={{ marginTop: 16 }}>{reg.fields.map((f) => <Field key={f.name} label={f.label + (f.type === "money" ? " (₹)" : "")} required={f.required} wide={f.type === "textarea"}>{input(f)}</Field>)}</div>
        <div className="erp-formactions" style={{ marginTop: 18 }}><button type="button" className="erp-btn ghost" onClick={onClose}>Cancel</button><button className="erp-btn" disabled={saving} data-testid="record-save-button">{saving ? "Saving…" : "Save"}</button></div>
      </form>
    </div>
  );
}

export default function Register() {
  const { key } = useParams();
  const { can } = useOutletContext();
  const api = useApi();
  const { data: reg, error, reload } = useLoad(`/registers/${key}`);
  const [dialog, setDialog] = useState(null);
  const [query, setQuery] = useState("");
  if (!reg || reg.key !== key) return <Loading error={error} />;
  const rows = reg.rows.filter((r) => reg.fields.some((f) => String(r[f.name] ?? "").toLowerCase().includes(query.toLowerCase())));
  const totals = reg.fields.filter((f) => f.type === "money").map((f) => `${f.label}: ${money(rows.reduce((t, r) => t + Number(r[f.name] || 0), 0))}`);
  const remove = async (r) => {
    if (!window.confirm("Delete this record?")) return;
    try { await api("delete", `/registers/${key}/${r.id}`); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div data-testid="erp-register">
      <p className="erp-crumbs"><Link to="/erp/modules">More Modules</Link> › {reg.group} › {reg.title}</p>
      <PageHead icon={LayoutGrid} title={reg.title} text={reg.description}>
        {key === "timetable" && <Link className="erp-btn ghost" to="/erp/timetable" data-testid="timetable-grid-link">Weekly grid view</Link>}
        <button className="erp-btn ghost" onClick={() => downloadCsv(`${key}.csv`, [reg.fields.map((f) => f.label), ...rows.map((r) => reg.fields.map((f) => r[f.name]))])} data-testid="register-export-button"><Download size={16} /> Export</button>
        <button className="erp-btn" onClick={() => setDialog({})} data-testid="register-add-button"><Plus size={16} /> Add</button>
      </PageHead>
      <div className="erp-filters"><div className="erp-search"><Search size={18} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search…" data-testid="register-search-input" /></div></div>
      <Card className="flush" testid="register-card">
        {rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="register-table">
          <thead><tr>{reg.fields.map((f) => <th key={f.name}>{f.label}</th>)}<th>Actions</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.id}>{reg.fields.map((f) => <td key={f.name} className={f.type === "textarea" ? "wrap" : ""}>{show(f, r[f.name])}</td>)}
            <td className="erp-actions">{(key === "expenses" || key === "payroll") && <Link title={key === "payroll" ? "Salary slip" : "Cash voucher"} to={`/erp/print/${key}/${r.id}`} className="erp-icon" data-testid={`record-print-${r.id}`}><Printer size={16} /></Link>}<button title="Edit" onClick={() => setDialog(r)} data-testid={`record-edit-${r.id}`}><Pencil size={16} /></button>{can("register:delete") && <button title="Delete" className="danger" onClick={() => remove(r)} data-testid={`record-delete-${r.id}`}><Trash2 size={16} /></button>}</td></tr>)}</tbody>
        </table></div> : <Empty>{reg.rows.length ? "Nothing matches this search." : "No records yet. Use “Add” to create the first one."}</Empty>}
        {totals.length > 0 && rows.length > 0 && <div className="erp-formactions pad"><b data-testid="register-totals">{rows.length} records · {totals.join(" · ")}</b></div>}
      </Card>
      {dialog && <RecordDialog reg={reg} row={dialog.id ? dialog : null} onClose={() => setDialog(null)} onSaved={() => { setDialog(null); reload(); }} />}
    </div>
  );
}

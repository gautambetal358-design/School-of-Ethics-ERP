import { useEffect, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { CalendarDays, Check, CheckCircle2, Clock, Download, Eye, FileText, Hourglass, Info, MessageSquarePlus, Paperclip, Plus, Search, Settings, Users, X, XCircle } from "lucide-react";
import { toast } from "sonner";
import { errorText, shortDate, todayIso, useApi, useLoad } from "@/erp/api";
import { BlobImg, when } from "@/erp/AppCommon";
import { Badge, Card, Empty, Field, Kpi, Loading, PageHead } from "@/erp/ui";

const period = (r) => (r.days === 1 ? shortDate(r.from_date) : `${shortDate(r.from_date)} – ${shortDate(r.to_date)}`);

// ---------- Teacher / staff: my requests and a new request ----------
function NewRequest({ types, onDone }) {
  const api = useApi();
  const [form, setForm] = useState({ category: "leave", type: types.leave[0], from_date: todayIso(), to_date: "", reason: "", details: "" });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }), "data-testid": `request-${key.replace("_", "-")}-input` });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const fd = new FormData();
    ["type", "from_date", "to_date", "reason", "details"].forEach((k) => fd.append(k, form[k]));
    if (file) fd.append("file", file);
    try { await api("post", "/app/requests", fd); toast.success("Request sent for approval"); onDone(); } catch (err) { toast.error(errorText(err)); setBusy(false); }
  };
  return (
    <form onSubmit={submit} data-testid="request-form">
      <div className="erp-tabs small">{[["leave", "Leave"], ["other", "Other Request"]].map(([k, label]) => <button type="button" key={k} className={form.category === k ? "on" : ""} onClick={() => setForm({ ...form, category: k, type: types[k][0] })} data-testid={`request-category-${k}`}>{label}</button>)}</div>
      <div className="erp-fields">
        <Field label="Request Type" required><select {...bind("type")}>{types[form.category].map((t) => <option key={t}>{t}</option>)}</select></Field>
        <Field label="Reason" required><input required minLength={3} maxLength={120} placeholder="e.g. Personal work" {...bind("reason")} /></Field>
        <Field label="From" required><input type="date" required {...bind("from_date")} /></Field>
        <Field label="To (leave blank for one day)"><input type="date" min={form.from_date} {...bind("to_date")} /></Field>
        <Field label="Additional Information" wide><textarea rows={3} maxLength={800} {...bind("details")} /></Field>
        <Field label="Supporting Document (PDF or photo, up to 5 MB)" wide><input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={(e) => setFile(e.target.files[0] || null)} data-testid="request-file-input" /></Field>
      </div>
      <div className="erp-formactions"><button className="erp-btn" disabled={busy} data-testid="request-submit-button"><Check size={16} /> {busy ? "Sending…" : "Submit Request"}</button></div>
    </form>
  );
}

function MyRequests() {
  const api = useApi();
  const { data, error, reload } = useLoad("/app/requests?scope=mine");
  const [tab, setTab] = useState("mine");
  if (!data) return <Loading error={error} />;
  const cancel = async (r) => {
    if (!window.confirm(`Cancel this ${r.type} request?`)) return;
    try { await api("delete", `/app/requests/${r.id}`); toast.success("Request cancelled"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div className="ap-screen" data-testid="my-requests">
      <PageHead icon={FileText} title="Leave & Other Requests" text="Ask for leave or permission and follow the decision" />
      <div className="ap-balance" data-testid="leave-balance">{data.balance.map((b) => <span key={b.type}><b>{b.left}</b>{b.type}<small>of {b.allowed} days left</small></span>)}</div>
      <div className="erp-tabs" role="tablist"><button role="tab" className={tab === "mine" ? "on" : ""} onClick={() => setTab("mine")} data-testid="requests-tab-mine">My Requests</button><button role="tab" className={tab === "new" ? "on" : ""} onClick={() => setTab("new")} data-testid="requests-tab-new"><Plus size={14} /> New Request</button></div>
      <Card>
        {tab === "new" ? <NewRequest types={{ leave: data.leave_types, other: data.other_types }} onDone={() => { setTab("mine"); reload(); }} />
          : !data.requests.length ? <Empty>You have not sent any request yet.</Empty> : (
            <ul className="ap-list" data-testid="my-requests-list">{data.requests.map((r) => (
              <li key={r.id} data-testid={`my-request-${r.request_no}`}><span className={`ap-ico ${r.category === "leave" ? "blue" : "orange"}`}><CalendarDays size={18} /></span>
                <div><b>{r.type}</b><p>{period(r)} · {r.reason}</p>{r.decision_comment && <p><i>{r.decided_by}: {r.decision_comment}</i></p>}</div>
                <small><Badge>{r.status}</Badge>{r.status === "Pending" && <button className="erp-link" onClick={() => cancel(r)} data-testid={`my-request-cancel-${r.request_no}`}>Cancel</button>}</small></li>))}</ul>)}
      </Card>
    </div>
  );
}

// ---------- Principal / Admin panel ----------
function Details({ id, onChanged }) {
  const api = useApi();
  const { data: r, error, reload } = useLoad(`/app/requests/${id}`);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setComment(""), [id]);
  if (!r) return <Loading error={error} />;
  const act = async (path, body, done) => {
    setBusy(true);
    try { await api("post", `/app/requests/${id}/${path}`, body); toast.success(done); setComment(""); reload(); onChanged(); } catch (err) { toast.error(errorText(err)); }
    setBusy(false);
  };
  const download = async () => {
    try { const blob = await api("get", `/app/requests/${id}/attachment`, undefined, { responseType: "blob" }); window.open(URL.createObjectURL(blob), "_blank", "noopener"); } catch (err) { toast.error("The attachment could not be opened."); }
  };
  return (
    <section className="erp-card rq-details" data-testid="request-details">
      <header className="rq-bar"><FileText size={20} /><h2>Request Details · {r.request_no}</h2><span className={`rq-state ${r.status.toLowerCase()}`} data-testid="request-details-status">{r.status === "Pending" ? "Pending Review" : r.status}</span></header>
      <div className="rq-grid">
        <div className="rq-person"><BlobImg path={r.has_photo ? `/staff/${r.staff_id}/photo` : ""} name={r.name} className="xl" />
          <div><h3>{r.name}</h3><p>{r.designation || r.role}{r.employee_no && ` • Emp. ID: ${r.employee_no}`}</p>
            <dl><div><dt>Request Type</dt><dd>{r.type}</dd></div><div><dt>{r.category === "leave" ? "Leave Period" : "Date"}</dt><dd>{period(r)} ({r.days} {r.days === 1 ? "Day" : "Days"})</dd></div><div><dt>Reason</dt><dd>{r.reason}</dd></div><div><dt>Applied On</dt><dd>{when(r.created_at)}</dd></div></dl></div></div>
        <div><h4><Info size={16} /> Additional Information</h4><p>{r.details || "No extra information given."}</p>
          {r.attachment && <button className="rq-file" onClick={download} data-testid="request-attachment-button"><Paperclip size={16} /><span><b>Attachment</b>{r.attachment.name}</span><Download size={16} /></button>}</div>
        <div><h4><Clock size={16} /> Leave Balance</h4><dl className="rq-balance" data-testid="request-balance">{r.balance.map((b) => <div key={b.type}><dt>{b.type}</dt><dd>{b.left} Days</dd></div>)}</dl></div>
        <div className="rq-actions">
          <textarea rows={2} maxLength={400} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={r.can_decide ? "Comment (needed to reject)" : "Write a comment"} data-testid="request-comment-input" />
          {r.can_decide && <><button className="erp-btn green" disabled={busy} onClick={() => act("decision", { action: "approve", comment }, "Request approved. The teacher has been notified.")} data-testid="request-approve-button"><CheckCircle2 size={17} /> Approve Request</button>
            <button className="erp-btn red" disabled={busy} onClick={() => (comment.trim().length < 3 ? toast.error("Write a short reason for rejecting") : act("decision", { action: "reject", comment }, "Request rejected. The teacher has been notified."))} data-testid="request-reject-button"><XCircle size={17} /> Reject Request</button></>}
          <button className="erp-btn ghost" disabled={busy || !comment.trim()} onClick={() => act("comments", { text: comment }, "Comment added")} data-testid="request-comment-button"><MessageSquarePlus size={17} /> Add Comment</button>
        </div>
      </div>
      <h4 className="rq-h">Request History</h4>
      <ul className="en-timeline" data-testid="request-history">{r.history.map((h, i) => <li key={i} className={h.action === "Rejected" ? "bad" : ""}><small>{when(h.at)}</small><b>{h.action} <span>by {h.by}</span></b>{h.comment && <span>“{h.comment}”</span>}</li>)}</ul>
    </section>
  );
}

function Allowance({ allowance, onSaved }) {
  const api = useApi();
  const [form, setForm] = useState(allowance);
  const save = async (e) => {
    e.preventDefault();
    try { await api("put", "/app/leave-allowance", { allowance: Object.fromEntries(Object.entries(form).map(([k, v]) => [k, Number(v) || 0])) }); toast.success("Leave days saved"); onSaved(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <Card title="Leave Days Per Year" icon={Settings} testid="leave-allowance-card"><form onSubmit={save} className="erp-fields three">
      {Object.keys(form).map((k) => <Field key={k} label={k}><input type="number" min={0} max={365} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} data-testid={`allowance-${k.split(" ")[0].toLowerCase()}-input`} /></Field>)}
      <div className="erp-formactions"><button className="erp-btn" data-testid="allowance-save-button">Save</button></div></form></Card>
  );
}

function Panel() {
  const { can } = useOutletContext();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const { data, error, reload } = useLoad("/app/requests?scope=all");
  const [tab, setTab] = useState("leave");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const picked = params.get("open") || "";
  useEffect(() => { const row = data?.requests.find((r) => r.id === picked); if (row) setTab(row.category); }, [data, picked]);
  if (!data) return <Loading error={error} />;
  const rows = data.requests.filter((r) => r.category === tab && (!status || r.status === status) && `${r.name} ${r.type} ${r.reason}`.toLowerCase().includes(query.toLowerCase()));
  const open = (id) => setParams({ open: id }, { replace: true });
  const quick = async (r, action) => {
    const comment = action === "reject" ? window.prompt(`Reason for rejecting ${r.name}'s ${r.type}:`) : "";
    if (action === "reject" && (!comment || comment.trim().length < 3)) return comment === null ? null : toast.error("Write a short reason for rejecting");
    try { await api("post", `/app/requests/${r.id}/decision`, { action, comment: comment || "" }); toast.success(`Request ${action === "approve" ? "approved" : "rejected"}. The teacher has been notified.`); reload(); open(r.id); } catch (err) { toast.error(errorText(err)); reload(); }
  };
  const current = picked && data.requests.some((r) => r.id === picked) ? picked : rows[0]?.id;
  return (
    <div data-testid="requests-panel">
      <PageHead icon={Users} title="Principal / Admin Panel" text="Review and manage teacher leave & other requests" />
      <div className="erp-kpis four">
        <Kpi icon={CalendarDays} label="Total Requests" value={data.stats.total} testid="requests-kpi-total" /><Kpi icon={CheckCircle2} label="Approved" value={data.stats.approved} tone="teal" testid="requests-kpi-approved" />
        <Kpi icon={XCircle} label="Rejected" value={data.stats.rejected} tone="orange" testid="requests-kpi-rejected" /><Kpi icon={Hourglass} label="Pending" value={data.stats.pending} tone="blue" testid="requests-kpi-pending" />
      </div>
      <div className="erp-filters rq-filters">
        <div className="erp-tabs" role="tablist" style={{ margin: 0 }}><button role="tab" className={tab === "leave" ? "on" : ""} onClick={() => setTab("leave")} data-testid="requests-tab-leave">Teacher Leave Requests</button><button role="tab" className={tab === "other" ? "on" : ""} onClick={() => setTab("other")} data-testid="requests-tab-other">Other Requests</button></div>
        <div className="erp-search"><Search size={18} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by Teacher Name or Request Type…" data-testid="requests-search-input" /></div>
        <select value={status} onChange={(e) => setStatus(e.target.value)} data-testid="requests-status-filter"><option value="">Filter: All</option>{["Pending", "Approved", "Rejected"].map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <Card className="flush">{rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="requests-table"><thead><tr><th>#</th><th>Teacher</th><th>Request Type</th><th>{tab === "leave" ? "Leave From" : "From"}</th><th>{tab === "leave" ? "Leave To" : "To"}</th><th>Days</th><th>Reason</th><th>Status</th><th>Action</th></tr></thead>
        <tbody>{rows.map((r, i) => (
          <tr key={r.id} className={r.id === current ? "picked" : ""} onClick={() => open(r.id)} data-testid={`request-row-${r.request_no}`}>
            <td>{i + 1}</td><td><b>{r.name}</b><small style={{ display: "block", color: "#5d7389" }}>({r.designation || r.role})</small></td><td>{r.type}</td><td>{shortDate(r.from_date)}</td><td>{shortDate(r.to_date)}</td><td>{r.days}</td><td>{r.reason}</td><td><Badge>{r.status}</Badge></td>
            <td className="erp-inline" onClick={(e) => e.stopPropagation()}>{r.status === "Pending" ? <><button className="erp-btn green sm" onClick={() => quick(r, "approve")} data-testid={`request-approve-${r.request_no}`}><Check size={14} /> Approve</button><button className="erp-btn red sm" onClick={() => quick(r, "reject")} data-testid={`request-reject-${r.request_no}`}><X size={14} /> Reject</button></>
              : <button className="erp-btn ghost sm" onClick={() => open(r.id)} data-testid={`request-view-${r.request_no}`}><Eye size={14} /> View</button>}</td>
          </tr>))}</tbody></table></div> : <Empty>{data.requests.length ? "No requests match." : "No requests have been sent yet."}</Empty>}</Card>
      {current && <Details key={current} id={current} onChanged={reload} />}
      {can("settings:write") && <Allowance allowance={data.allowance} onSaved={reload} />}
    </div>
  );
}

export default function Requests() {
  const { can } = useOutletContext();
  return can("request:decide") ? <Panel /> : can("request:create") ? <MyRequests /> : <Empty>Requests are not available for this account.</Empty>;
}

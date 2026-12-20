import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, Bell as BellIcon, CalendarCheck, Check, CheckCheck, FileText, Info, Megaphone, MessageCircle, MessageSquare, Send, Wallet } from "lucide-react";
import { toast } from "sonner";
import { errorText, timeAgo, useApi, useLoad } from "@/erp/api";
import { Empty, Loading } from "@/erp/ui";

export const when = (iso) => new Date(iso).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
export const initials = (name) => (name || "?").split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const KIND = { notice: [Megaphone, "blue"], message: [MessageSquare, "violet"], request: [FileText, "orange"], attendance: [CalendarCheck, "green"], result: [Info, "blue"], fee: [Wallet, "orange"] };

// A private image (staff photo, child photo) fetched with the signed-in person's token.
export function BlobImg({ path, name, className = "" }) {
  const api = useApi();
  const [url, setUrl] = useState("");
  useEffect(() => {
    let blobUrl = "";
    setUrl("");
    if (path) api("get", path, undefined, { responseType: "blob" }).then((blob) => { blobUrl = URL.createObjectURL(blob); setUrl(blobUrl); }).catch(() => {});
    return () => blobUrl && URL.revokeObjectURL(blobUrl);
  }, [api, path]);
  return <span className={`ap-face ${className}`}>{url ? <img src={url} alt={name || ""} /> : initials(name)}</span>;
}

// Bell with the unread count; checks again every minute.
export function Bell({ to = "/erp/notifications" }) {
  const api = useApi();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    const load = () => api("get", "/app/notifications").then((d) => setUnread(d.unread)).catch(() => {});
    load();
    const timer = setInterval(load, 60000);
    return () => clearInterval(timer);
  }, [api]);
  return <Link to={to} className="ap-bell" aria-label="Notifications" data-testid="notification-bell"><BellIcon size={20} />{unread > 0 && <i data-testid="notification-unread-count">{unread > 9 ? "9+" : unread}</i>}</Link>;
}

export function NotificationCentre() {
  const api = useApi();
  const navigate = useNavigate();
  const [tab, setTab] = useState("all");
  const { data, error, reload } = useLoad(`/app/notifications?tab=${tab}`);
  const read = async (id) => { try { await api("post", `/app/notifications/read${id ? `?notification_id=${id}` : ""}`); reload(); } catch (err) { toast.error(errorText(err)); } };
  const open = async (n) => { if (!n.read) await read(n.id); if (n.link) navigate(n.link); };
  return (
    <div className="ap-screen" data-testid="notification-centre">
      <div className="erp-tabs" role="tablist">{[["all", "All"], ["messages", "Messages"], ["alerts", "Alerts"]].map(([k, label]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => setTab(k)} data-testid={`notification-tab-${k}`}>{label}</button>)}</div>
      {!data ? <Loading error={error} /> : !data.items.length ? <Empty>No notifications yet.</Empty> : (
        <ul className="ap-list" data-testid="notification-list">{data.items.map((n) => { const [Icon, tone] = KIND[n.kind] || [Info, "blue"]; return (
          <li key={n.id} className={n.read ? "" : "unread"} onClick={() => open(n)} data-testid={`notification-${n.id}`}><span className={`ap-ico ${tone}`}><Icon size={18} /></span><div><b>{n.title}</b><p>{n.text}</p></div><small>{timeAgo(n.created_at)}</small></li>); })}</ul>)}
      {data && data.unread > 0 && <button className="erp-btn ap-wide" onClick={() => read("")} data-testid="notification-mark-all-read"><CheckCheck size={16} /> Mark All as Read</button>}
    </div>
  );
}

// One teacher-parent conversation; opening it marks the other side's messages as read.
export function Conversation({ threadId, onBack, canWhatsapp }) {
  const api = useApi();
  const { data, error, reload } = useLoad(`/app/threads/${threadId}`);
  const [text, setText] = useState("");
  const [wa, setWa] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!data) return <Loading error={error} />;
  const send = async (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    setBusy(true);
    try { await api("post", `/app/threads/${threadId}/messages`, { text, whatsapp: wa }); setText(""); reload(); } catch (err) { toast.error(errorText(err)); }
    setBusy(false);
  };
  const { thread, side, messages } = data;
  return (
    <div className="ap-chat" data-testid="conversation">
      <header><button type="button" className="erp-icon" onClick={onBack} aria-label="Back" data-testid="conversation-back"><ArrowLeft size={18} /></button>
        <div><b>{side === "staff" ? `${thread.student_name}'s Parent` : thread.staff_name}</b><small>{thread.student_name} · {thread.class_name}-{thread.section}</small></div></header>
      <div className="ap-bubbles">{messages.map((m) => (
        <p key={m.id} className={m.from === side ? "me" : ""} data-testid={`message-${m.id}`}>{m.text}<small>{when(m.at)}{m.from === side && (m.read_at ? <span title="Read"><CheckCheck size={13} /> Read</span> : <span title="Sent"><Check size={13} /> Sent</span>)}
          {m.whatsapp && <span title="WhatsApp"><MessageCircle size={12} /> {m.whatsapp === "not_connected" ? "WhatsApp not connected" : `WhatsApp ${m.whatsapp}`}</span>}</small></p>))}</div>
      <form onSubmit={send}>
        {side === "staff" && canWhatsapp && <label className="ap-check"><input type="checkbox" checked={wa} onChange={(e) => setWa(e.target.checked)} data-testid="conversation-whatsapp-check" /> Also send on WhatsApp</label>}
        <div><input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder="Type a message…" data-testid="conversation-input" /><button className="erp-btn" disabled={busy || !text.trim()} data-testid="conversation-send"><Send size={16} /></button></div>
      </form>
    </div>
  );
}

export function ThreadList({ threads, onOpen, empty }) {
  if (!threads.length) return <Empty>{empty}</Empty>;
  return (
    <ul className="ap-list" data-testid="thread-list">{threads.map((t) => (
      <li key={t.id} className={t.unread ? "unread" : ""} onClick={() => onOpen(t.id)} data-testid={`thread-${t.id}`}><span className="ap-face">{initials(t.student_name)}</span>
        <div><b>{t.student_name} <em>{t.class_name}-{t.section}</em></b><p>{t.last_text}</p></div><small>{timeAgo(t.last_at)}{t.unread > 0 && <i>{t.unread}</i>}</small></li>))}</ul>
  );
}

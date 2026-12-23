import { useEffect, useState } from "react";
import { useOutletContext, useSearchParams } from "react-router-dom";
import { CheckCheck, ExternalLink, Megaphone, MessageCircle, MessageSquare, Send, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { classOptions, errorText, firstClass, sectionOptions, useApi, useLoad } from "@/erp/api";
import { Conversation, ThreadList, when } from "@/erp/AppCommon";
import { Card, Empty, Field, Loading, PageHead, ClassOptions } from "@/erp/ui";

const WA_STATE = { not_connected: "not connected", failed: "failed", accepted: "queued", sent: "sent", delivered: "delivered", read: "read" };
const waLine = (w) => Object.entries(w).map(([k, n]) => `${n} ${WA_STATE[k] || k}`).join(", ") || "sending…";
const ClassPick = ({ meta, value, onChange, tid }) => (<>
  <Field label="Class"><select value={value.class_name} onChange={(e) => onChange({ class_name: e.target.value, section: sectionOptions(meta, e.target.value)[0] })} data-testid={`${tid}-class-select`}><ClassOptions meta={meta} only={classOptions(meta)} /></select></Field>
  <Field label="Section"><select value={value.section} onChange={(e) => onChange({ ...value, section: e.target.value })} data-testid={`${tid}-section-select`}>{sectionOptions(meta, value.class_name).map((s) => <option key={s}>{s}</option>)}</select></Field></>);

// ---------- Messages: teacher to one parent ----------
function NewMessage({ meta, connected, onSent }) {
  const api = useApi();
  const [cls, setCls] = useState(firstClass(meta));
  const { data } = useLoad(cls.class_name ? `/app/contacts?class_name=${encodeURIComponent(cls.class_name)}&section=${cls.section}` : "");
  const [student, setStudent] = useState("");
  const [text, setText] = useState("");
  const [wa, setWa] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setStudent(""), [cls]);
  if (!cls.class_name) return <Empty>No class is assigned to you yet.</Empty>;
  const person = data?.students.find((s) => s.id === student);
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    try { const done = await api("post", "/app/threads", { student_id: student, text, whatsapp: wa }); toast.success(person.has_login ? "Message sent to the parent's app" : "Message saved. The parent will see it when they sign in to the app."); onSent(done.thread_id); } catch (err) { toast.error(errorText(err)); }
    setBusy(false);
  };
  return (
    <form onSubmit={send} data-testid="new-message-form">
      <div className="erp-fields"><ClassPick meta={meta} value={cls} onChange={setCls} tid="message" />
        <Field label="Student" required wide><select required value={student} onChange={(e) => setStudent(e.target.value)} data-testid="message-student-select"><option value="">Choose a student</option>{(data?.students || []).map((s) => <option key={s.id} value={s.id}>{s.name}{s.roll_no ? ` (Roll ${s.roll_no})` : ""}{s.has_login ? "" : " – parent not on app yet"}</option>)}</select></Field>
        <Field label="Message" required wide><textarea required rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} data-testid="message-text-input" /></Field></div>
      <label className="ap-check"><input type="checkbox" checked={wa} onChange={(e) => setWa(e.target.checked)} data-testid="message-whatsapp-check" /> Also send through the school's WhatsApp number{!connected && " (not connected yet)"}</label>
      <div className="erp-formactions">{person?.phone && <a className="erp-btn ghost wa" href={`https://wa.me/${person.phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer" data-testid="message-wa-chat-link"><MessageCircle size={16} /> Open WhatsApp Chat</a>}
        <button className="erp-btn" disabled={busy || !student} data-testid="message-send-button"><Send size={16} /> Send Message</button></div>
    </form>
  );
}

// ---------- Notices ----------
function NoticeForm({ meta, can, connected, onSent }) {
  const api = useApi();
  const [form, setForm] = useState({ title: "", message: "", audience: "class", whatsapp: false });
  const [cls, setCls] = useState(firstClass(meta));
  const [busy, setBusy] = useState(false);
  const send = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const done = await api("post", "/app/notices", { ...form, ...cls });
      toast.success(`Notice shared with ${done.recipients} app user${done.recipients === 1 ? "" : "s"}${done.whatsapp === "not_connected" ? ". WhatsApp is not connected yet, so it was not sent there." : done.whatsapp === "queued" ? " and queued on WhatsApp" : ""}`);
      setForm({ ...form, title: "", message: "" }); onSent();
    } catch (err) { toast.error(errorText(err)); }
    setBusy(false);
  };
  return (
    <form onSubmit={send} data-testid="notice-form">
      <div className="erp-fields">
        <Field label="Send To" required><select value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value })} data-testid="notice-audience-select">
          {cls.class_name && <option value="class">Parents of one class</option>}{can("notice:school") && <option value="school">Whole school (parents and staff)</option>}{can("notice:school") && <option value="staff">Teachers and staff only</option>}</select></Field>
        {form.audience === "class" ? <ClassPick meta={meta} value={cls} onChange={setCls} tid="notice" /> : <span />}
        <Field label="Title" required wide><input required minLength={3} maxLength={120} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} data-testid="notice-title-input" /></Field>
        <Field label="Notice" required wide><textarea required minLength={3} rows={4} maxLength={1500} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} data-testid="notice-message-input" /></Field></div>
      {form.audience !== "staff" && <label className="ap-check"><input type="checkbox" checked={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.checked })} data-testid="notice-whatsapp-check" /> Also send to parents through the school's WhatsApp number{!connected && " (not connected yet)"}</label>}
      <div className="erp-formactions"><button className="erp-btn" disabled={busy} data-testid="notice-send-button"><Megaphone size={16} /> Share Notice</button></div>
    </form>
  );
}

export function NoticeList({ notices, onRead, onDelete }) {
  if (!notices.length) return <Empty>No notices yet.</Empty>;
  return (
    <ul className="ap-list tall" data-testid="notice-list">{notices.map((n) => (
      <li key={n.id} className={n.read ? "" : "unread"} onClick={() => !n.read && onRead(n.id)} data-testid={`notice-${n.id}`}><span className="ap-ico blue"><Megaphone size={18} /></span>
        <div><b>{n.title}</b><p className="full">{n.message}</p>
          <p><em>{n.audience === "class" ? `${n.class_name}-${n.section}` : n.audience === "staff" ? "Staff" : "Whole school"}</em> {n.by_name} · {when(n.created_at)}</p>
          {n.recipients !== undefined && <p className="ap-delivery" data-testid={`notice-delivery-${n.id}`}><CheckCheck size={14} /> Read by {n.read_count} of {n.recipients} app users{n.whatsapp && <> · <MessageCircle size={13} /> WhatsApp: {waLine(n.whatsapp)}</>}</p>}</div>
        {onDelete && n.recipients !== undefined && <small><button className="erp-icon danger" title="Remove notice" onClick={(e) => { e.stopPropagation(); onDelete(n); }} data-testid={`notice-delete-${n.id}`}><Trash2 size={15} /></button></small>}</li>))}</ul>
  );
}

// ---------- Class WhatsApp groups + official WhatsApp set-up ----------
function Groups({ meta, data, can, reload }) {
  const api = useApi();
  const [cls, setCls] = useState(firstClass(meta));
  const [url, setUrl] = useState("");
  const [tpl, setTpl] = useState(data.whatsapp || { template: "", language: "" });
  useEffect(() => setUrl(data.groups.find((g) => g.class_name === cls.class_name && g.section === cls.section)?.url || ""), [cls, data]);
  const save = async (e) => { e.preventDefault(); try { await api("put", "/app/groups", { ...cls, url: url.trim() }); toast.success(url.trim() ? "Group link saved" : "Group link removed"); reload(); } catch (err) { toast.error("Paste the group's invite link (it starts with https://chat.whatsapp.com/)"); } };
  const saveTpl = async (e) => { e.preventDefault(); try { await api("put", "/app/whatsapp-template", tpl); toast.success("Template saved"); reload(); } catch (err) { toast.error("Use the template name exactly as approved in WhatsApp Manager (small letters, numbers, _) and a language code like en or en_US"); } };
  return (<>
    <Card title="Class WhatsApp Groups" icon={Users} testid="groups-card">
      <p className="erp-note">Paste each class group's invite link once. Teachers and parents of that class then open the group from their app in one tap.</p>
      {cls.class_name && <form onSubmit={save} className="erp-fields"><ClassPick meta={meta} value={cls} onChange={setCls} tid="group" />
        <Field label="Group invite link" wide><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://chat.whatsapp.com/…" data-testid="group-url-input" /></Field>
        <div className="erp-formactions"><button className="erp-btn" data-testid="group-save-button">Save Link</button></div></form>}
      {data.groups.filter((g) => g.url).length ? <ul className="ap-list" data-testid="groups-list">{data.groups.filter((g) => g.url).map((g) => (
        <li key={g.class_name + g.section}><span className="ap-ico green"><MessageCircle size={18} /></span><div><b>{g.class_name}-{g.section} Group</b><p>{g.url}</p></div><small><a className="erp-btn ghost sm wa" href={g.url} target="_blank" rel="noreferrer" data-testid={`group-open-${g.class_name}-${g.section}`}><ExternalLink size={14} /> Open</a></small></li>))}</ul> : <Empty>No group link saved yet.</Empty>}
    </Card>
    {can("settings:write") && data.whatsapp && (
      <Card title="Official WhatsApp Messages" icon={MessageCircle} testid="whatsapp-setup-card">
        <p className={`ap-state ${data.whatsapp_connected ? "on" : ""}`} data-testid="whatsapp-status">{data.whatsapp_connected ? "Connected: notices and messages can be sent from the school's WhatsApp Business number." : "Not connected yet. Notices and messages reach parents inside the app; WhatsApp sending starts after the school's WhatsApp Business keys are added."}</p>
        <form onSubmit={saveTpl} className="erp-fields"><Field label="Approved template name"><input required value={tpl.template} onChange={(e) => setTpl({ ...tpl, template: e.target.value })} data-testid="whatsapp-template-input" /></Field>
          <Field label="Template language code"><input required value={tpl.language} onChange={(e) => setTpl({ ...tpl, language: e.target.value })} data-testid="whatsapp-language-input" /></Field>
          <Field label="Student Check-In template name"><input required value={tpl.checkin_template} onChange={(e) => setTpl({ ...tpl, checkin_template: e.target.value })} data-testid="whatsapp-checkin-input" /></Field>
          <Field label="Student Check-Out template name"><input required value={tpl.checkout_template} onChange={(e) => setTpl({ ...tpl, checkout_template: e.target.value })} data-testid="whatsapp-checkout-input" /></Field>
          <Field label="Check-in / check-out messages to parents" wide><label className="erp-check"><input type="checkbox" checked={tpl.scan_alerts} onChange={(e) => setTpl({ ...tpl, scan_alerts: e.target.checked })} data-testid="whatsapp-scan-toggle" /> Send a WhatsApp message to the parent when a face scan checks a student in or out</label></Field>
          <div className="erp-formactions"><button className="erp-btn ghost" data-testid="whatsapp-template-save">Save</button></div></form>
        <details className="erp-note" data-testid="whatsapp-scan-help"><summary><b>Text to submit in WhatsApp Manager for the two attendance templates</b> (category Utility; variables {"{{1}}"} name, {"{{2}}"} date, {"{{3}}"} time, {"{{4}}"} class)</summary>
          <pre className="wa-tpl">{`School of Ethics, Kangaon\n\nDear Parent,\nYour child {{1}} has successfully checked in at school.\n\nDate: {{2}}\nArrival Time: {{3}}\nClass: {{4}}\nStatus: Present\n\nThank you.\nSchool of Ethics`}</pre>
          <pre className="wa-tpl">{`School of Ethics, Kangaon\n\nDear Parent,\nYour child {{1}} has checked out from school.\n\nDate: {{2}}\nDeparture Time: {{3}}\nClass: {{4}}\nStatus: Checked Out\n\nThank you.\nSchool of Ethics`}</pre></details>
        <p className="erp-note">The notice template body must have two variables: {"{{1}}"} = heading, {"{{2}}"} = text. Status updates address for Meta: <b>{process.env.REACT_APP_BACKEND_URL}/api/whatsapp/webhook</b></p>
      </Card>)}
  </>);
}

export default function Communication() {
  const { meta, can } = useOutletContext();
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const tab = params.get("thread") ? "messages" : params.get("tab") || "messages";
  const threads = useLoad("/app/threads");
  const notices = useLoad("/app/notices");
  const groups = useLoad("/app/groups");
  const [composing, setComposing] = useState(false);
  if (!threads.data || !notices.data || !groups.data) return <Loading error={threads.error || notices.error || groups.error} />;
  const go = (next) => { setComposing(false); setParams(next, { replace: true }); };
  const readNotice = async (id) => { await api("post", `/app/notices/${id}/read`).catch(() => {}); notices.reload(); };
  const removeNotice = async (n) => { if (!window.confirm(`Remove the notice "${n.title}"?`)) return; try { await api("delete", `/app/notices/${n.id}`); toast.success("Notice removed"); notices.reload(); } catch (err) { toast.error(errorText(err)); } };
  const connected = groups.data.whatsapp_connected;
  return (
    <div data-testid="erp-communication">
      <PageHead icon={MessageSquare} title="Parent Communication" text="Messages to parents, class and school notices, WhatsApp groups" />
      <div className="erp-tabs" role="tablist">{[["messages", "Messages"], ["notices", "Notices"], ["groups", "WhatsApp Groups"]].map(([k, label]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => go({ tab: k })} data-testid={`communication-tab-${k}`}>{label}</button>)}</div>
      {tab === "messages" && (params.get("thread") ? <Card><Conversation threadId={params.get("thread")} canWhatsapp onBack={() => { threads.reload(); go({ tab: "messages" }); }} /></Card> : (
        <div className="erp-grid two">
          <Card title="Conversations" icon={MessageSquare} testid="threads-card"><ThreadList threads={threads.data.threads} onOpen={(id) => go({ thread: id })} empty="No conversations yet. Send the first message to a parent." /></Card>
          <Card title="Send Message to Parents" icon={Send} testid="new-message-card">{composing ? <NewMessage meta={meta} connected={connected} onSent={(id) => { threads.reload(); go({ thread: id }); }} /> : <button className="erp-btn ap-wide" onClick={() => setComposing(true)} data-testid="new-message-button"><Send size={16} /> Send Message to Parents</button>}</Card>
        </div>))}
      {tab === "notices" && <div className="erp-grid two">
        <Card title="Notices" icon={Megaphone} testid="notices-card"><NoticeList notices={notices.data.notices} onRead={readNotice} onDelete={removeNotice} /></Card>
        <Card title="Share Notice" icon={Megaphone} testid="notice-form-card"><NoticeForm meta={meta} can={can} connected={connected} onSent={notices.reload} /></Card></div>}
      {tab === "groups" && <Groups meta={meta} data={groups.data} can={can} reload={groups.reload} />}
    </div>
  );
}

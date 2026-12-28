import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { UserButton, useClerk } from "@clerk/react";
import { Bus, ChevronRight, KeyRound, LogOut, User, ArrowLeft, Bell as BellIcon, CalendarCheck, CalendarDays, ClipboardList, Home, Megaphone, MessageCircle, MessageSquare, Send, Wallet } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { toast } from "sonner";
import { errorText, money, shortDate, useApi, useLoad } from "@/erp/api";
import { Bell, BlobImg, Conversation, NotificationCentre, ThreadList } from "@/erp/AppCommon";
import { NoticeList } from "@/erp/Communication";
import { InstallButton } from "@/erp/Install";
import { PayNow } from "@/erp/FeePay";
import { ParentVan } from "@/erp/ParentVan";
import { Badge, Card, Empty, Loading, LOGO } from "@/erp/ui";

const DAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const BANNER = "https://customer-assets-4nw71qhi.emergentagent.net/job_school-of-ethics--5xzac5iv/artifacts/0018d6f4c340cca6_WhatsApp%20Image%202026-12-08%20at%203.48.50%20PM.jpeg";
const TILES = [["profile", "My Profile", User, "blue"], ["attendance", "Attendance", CalendarCheck, "blue"], ["results", "Results", ClipboardList, "violet"], ["notices", "Notices", Megaphone, "orange"], ["messages", "Messages", MessageSquare, "blue"], ["fees", "Fees", Wallet, "green"], ["van", "School Van", Bus, "orange"], ["timetable", "Timetable", CalendarDays, "violet"], ["homework", "Homework", ClipboardList, "green"]];
const TITLE = { attendance: "Child Attendance", results: "Examination Results", notices: "Notices & Messages", messages: "Messages", fees: "Fees & Payments", van: "School Van", timetable: "Class Timetable", notifications: "Notifications", profile: "My Profile", homework: "Homework & Assignments" };

function Attendance({ child, extra }) {
  const m = extra.month;
  return (<>
    <Card><div className="ap-ring-row"><div className="ap-ring" style={{ "--v": m.percent ?? 0 }} data-testid="parent-attendance-percent"><b>{m.percent === null ? "—" : `${m.percent}%`}</b></div><div><h3>Attendance</h3><p>This Month</p>
      <p className="erp-note">Whole year: {child.attendance.percent === null ? "—" : `${child.attendance.percent}%`} ({child.attendance.present} present, {child.attendance.absent} absent)</p></div></div>
      <dl className="ap-overview"><div><dt>Present</dt><dd>{m.present}</dd></div><div><dt>Absent</dt><dd>{m.absent}</dd></div></dl></Card>
    <Card title="Attendance History" icon={CalendarCheck} testid="parent-attendance-history">{extra.history.length ? <ul className="ap-days">{extra.history.map((r) => <li key={r.date} className={r.status === "P" ? "p" : "a"}><span>{shortDate(r.date)}</span><b>{r.status === "P" ? "Present" : "Absent"}</b></li>)}</ul> : <Empty>Attendance has not been marked yet.</Empty>}</Card>
  </>);
}

function Results({ child }) {
  const exams = [...new Set(child.marks.map((m) => m.exam))];
  if (!exams.length) return <Card><Empty>No results have been published yet.</Empty></Card>;
  return exams.map((exam) => { const rows = child.marks.filter((m) => m.exam === exam); const got = rows.reduce((t, m) => t + m.marks, 0), max = rows.reduce((t, m) => t + m.max_marks, 0); return (
    <Card key={exam} title={exam} icon={ClipboardList} className="flush" action={<b>{max ? Math.round(got * 1000 / max) / 10 : 0}%</b>} testid={`parent-result-${exam}`}>
      <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Subject</th><th>Marks</th></tr></thead><tbody>{rows.map((m) => <tr key={m.id}><td>{m.subject}</td><td>{m.marks} / {m.max_marks}</td></tr>)}<tr><td><b>Total</b></td><td><b>{got} / {max}</b></td></tr></tbody></table></div></Card>); });
}

function Messages({ child, extra, thread, go }) {
  const api = useApi();
  const { data, error, reload } = useLoad("/app/threads");
  const [text, setText] = useState("");
  if (thread) return <Card><Conversation threadId={thread} onBack={() => go({ tab: "messages" })} /></Card>;
  if (!data) return <Loading error={error} />;
  const start = async (e) => {
    e.preventDefault();
    try { const done = await api("post", "/app/threads", { student_id: child.student.id, text }); setText(""); reload(); go({ thread: done.thread_id }); } catch (err) { toast.error(errorText(err)); }
  };
  return (<>
    <Card title="Messages from Teachers" icon={MessageSquare} testid="parent-threads"><ThreadList threads={data.threads.filter((t) => t.student_id === child.student.id)} onOpen={(id) => go({ thread: id })} empty="No messages yet." /></Card>
    <Card title={extra.class_teacher ? `Write to Class Teacher (${extra.class_teacher})` : "Write to Class Teacher"} icon={Send} testid="parent-new-message">
      {extra.class_teacher ? <form onSubmit={start} className="ap-compose"><textarea required rows={3} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type your message…" data-testid="parent-message-input" /><button className="erp-btn" data-testid="parent-message-send"><Send size={16} /> Send</button></form>
        : <Empty>The class teacher is not on the app yet. Please contact the school office.</Empty>}</Card>
  </>);
}

function Fees({ child, pay }) {
  const { fees, payments } = child;
  return (<>
    <Card testid="parent-fees-due"><div className="ap-due"><span className="ap-ico blue"><Wallet size={24} /></span><div><span>Total Due</span><b>{money(fees.outstanding)}</b>
      <small>{fees.overdue > 0 ? `${money(fees.overdue)} overdue since ${shortDate(fees.overdue_since)}` : fees.outstanding > 0 ? `Next due on ${shortDate(fees.next_due)}` : "All fees paid. Thank you!"}</small></div></div>
      {fees.outstanding > 0 && <PayNow amount={fees.outstanding} pay={pay} />}</Card>
    <Card title="Fee Details" icon={Wallet} className="flush"><div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Fee</th><th>Due Date</th><th>Amount</th><th>Balance</th><th>Status</th></tr></thead><tbody>{fees.dues.map((d) => <tr key={d.name}><td>{d.name}</td><td>{shortDate(d.due_date)}</td><td>{money(d.amount)}</td><td>{money(d.balance)}</td><td><Badge>{d.status}</Badge></td></tr>)}</tbody></table></div></Card>
    <Card title="Payments Made" icon={Wallet} className="flush">{payments.length ? <div className="erp-table-wrap"><table className="erp-table"><thead><tr><th>Date</th><th>Receipt</th><th>Mode</th><th>Amount</th></tr></thead><tbody>{payments.map((p) => <tr key={p.id}><td>{shortDate(p.date)}</td><td>{p.receipt_no}</td><td>{p.mode}</td><td>{money(p.amount)}</td></tr>)}</tbody></table></div> : <Empty>No payments recorded yet.</Empty>}</Card>
  </>);
}

function Timetable({ extra }) {
  if (!extra.timetable.length) return <Card><Empty>The school has not added this class's timetable yet.</Empty></Card>;
  return DAYS.filter((d) => extra.timetable.some((p) => p.day === d)).map((day) => (
    <Card key={day} title={day} icon={CalendarDays} testid={`parent-timetable-${day}`}><ul className="ap-days">{extra.timetable.filter((p) => p.day === day).map((p, i) => <li key={i}><span>{p.start_time || `Period ${p.period}`}{p.end_time ? ` – ${p.end_time}` : ""}</span><b>{p.subject}</b><small>{p.teacher}</small></li>)}</ul></Card>));
}


function Homework({ child }) {
  const api = useApi();
  const { data, error, reload } = useLoad("/app/homework");
  const [responses, setResponses] = useState({});
  const [busy, setBusy] = useState("");
  if (!data) return <Loading error={error} />;
  const items = data.children.find((row) => row.student_id === child.student.id)?.assignments || [];
  const submit = async (item) => {
    const response = (responses[item.id] ?? item.submission?.response ?? "").trim();
    if (!response) return toast.error("Enter your answer or a note before submitting.");
    setBusy(item.id);
    try {
      await api("post", "/app/homework/submit", { assignment_id: item.id, student_id: child.student.id, response }, { skipOfflineQueue: true, requireNetwork: true });
      toast.success("Your response was sent to the teacher.");
      setResponses((old) => ({ ...old, [item.id]: "" }));
      reload();
    } catch (err) { toast.error(errorText(err)); }
    finally { setBusy(""); }
  };
  if (!items.length) return <Card title="Homework & Assignments" icon={ClipboardList}><Empty>There is no published homework or assignment for this class yet.</Empty></Card>;
  return items.map((item) => <Card key={item.id} title={item.title} icon={ClipboardList} testid={`parent-homework-${item.id}`} action={<Badge>{item.kind}</Badge>}>
    <p><b>{item.subject}</b>{item.section ? ` · Section ${item.section}` : ""} · Due {shortDate(item.due_at)}</p>
    {item.lesson_titles?.length > 0 && <p className="erp-note">Lessons: {item.lesson_titles.join(", ")}</p>}
    <p className="erp-note">{item.question_count} {item.question_type} questions · {item.total_marks || "—"} marks · {item.submission_type} submission</p>
    {item.submission?.status === "Submitted" && <div className="ap-days"><b>Submitted · {shortDate(item.submission.submitted_at)}</b><p>{item.submission.response}</p><small>You can update your response below.</small></div>}
    <form className="ap-compose" onSubmit={(e) => { e.preventDefault(); submit(item); }}>
      <textarea rows={4} maxLength={10000} value={responses[item.id] ?? item.submission?.response ?? ""} onChange={(e) => setResponses((old) => ({ ...old, [item.id]: e.target.value }))} placeholder="Type your answer or a note for the teacher…" data-testid={`parent-homework-response-${item.id}`} />
      <button className="erp-btn" disabled={busy === item.id} data-testid={`parent-homework-submit-${item.id}`}>{busy === item.id ? "Sending…" : item.submission ? "Update response" : "Submit response"}</button>
    </form>
  </Card>);
}

function Profile({ child, me, go }) {
  const { signOut } = useClerk();
  const s = child.student;
  const links = [["attendance", "Attendance History", CalendarCheck], ["results", "Academic Performance", ClipboardList], ["fees", "Fee Details", Wallet], ["timetable", "Class Timetable", CalendarDays]];
  return (
    <Card testid="parent-profile">
      <dl className="st-info">{[["Student ID", s.admission_no], ["Class", `${s.class_name} - ${s.section}`], ["Roll No.", s.roll_no], ["Phone", s.mobile], ["Parent Name", [s.father_name, s.mother_name].filter(Boolean).join(" & ")], ["Login", me.email]].map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || "—"}</dd></div>)}</dl>
      <ul className="ap-list fw-menu">{links.map(([k, label, Icon]) => <li key={k}><button onClick={() => go({ tab: k })} data-testid={`parent-profile-${k}`}><Icon size={18} /> {label} <ChevronRight size={16} /></button></li>)}
        <li><Link to="/set-password" data-testid="parent-profile-password"><KeyRound size={18} /> Change Password <ChevronRight size={16} /></Link></li>
        <li><button className="out" onClick={() => signOut({ redirectUrl: "/sign-in" })} data-testid="parent-profile-logout"><LogOut size={18} /> Logout <ChevronRight size={16} /></button></li></ul>
    </Card>
  );
}

export function ParentApp({ me }) {
  const api = useApi();
  const [params, setParams] = useSearchParams();
  const portal = useLoad("/portal");
  const extras = useLoad("/app/parent");
  const notices = useLoad("/app/notices");
  const [pick, setPick] = useState(0);
  if (!portal.data || !extras.data || !notices.data) return <div className="erp erp-portal"><div className="erp-main"><Loading error={portal.error || extras.error || notices.error} /></div></div>;
  const tab = params.get("thread") ? "messages" : params.get("tab") || "home";
  const go = (next) => setParams(next, { replace: true });
  const child = portal.data.children[Math.min(pick, portal.data.children.length - 1)];
  const extra = child && extras.data.children.find((c) => c.student_id === child.student.id);
  const readNotice = async (id) => { await api("post", `/app/notices/${id}/read`).catch(() => {}); notices.reload(); };
  const unreadNotices = notices.data.notices.filter((n) => !n.read).length;
  return (
    <div className="erp erp-portal ap-parent ap-navy" data-testid="erp-portal"><div className="erp-main">
      <header className="erp-top">{tab === "home" ? <><img src={LOGO} alt="School of Ethics" className="ap-logo" /><span className="ap-school"><b>School of Ethics, Kangaon</b><small>Learn • Grow • Excel</small></span></> : <button className="erp-icon" onClick={() => go({})} aria-label="Back" data-testid="parent-back"><ArrowLeft size={20} /></button>}
        <b className="ap-title" style={{ flex: 1 }}>{tab === "home" ? "" : TITLE[tab]}</b><InstallButton /><Bell to="/erp?tab=notifications" /><UserButton /></header>
      <main className="erp-content">
        {!child || !extra ? <div className="erp-card" data-testid="erp-pending-screen"><h2 style={{ marginTop: 0 }}>Waiting for approval</h2><p>You are signed in as <b>{me.email}</b>. <b>Parents and students:</b> ask the school office to add this email address to the student's record, then refresh this page to see fees, attendance and results. <b>School staff:</b> ask the administrator to give this account access on the Users page.</p></div> : (
          <section className="ap-screen" data-testid={`portal-child-${child.student.admission_no}`}>
            {portal.data.children.length > 1 && <div className="erp-tabs small" data-testid="parent-child-switch">{portal.data.children.map((c, i) => <button key={c.student.id} className={i === pick ? "on" : ""} onClick={() => setPick(i)}>{c.student.name.split(" ")[0]}</button>)}</div>}
            {tab === "home" && <div className="ap-banner" style={{ backgroundImage: `url("${BANNER}")` }} data-testid="parent-banner"><p>“Education for a<br />Better Tomorrow”</p></div>}
            {tab !== "notifications" && <div className="ap-profile"><BlobImg path={extra.photo_file_id ? `/app/student-photo/${child.student.id}` : ""} name={child.student.name} className="lg" />
              <div>{tab === "home" && <small>Hello, {child.student.name.split(" ")[0]}'s Parent!</small>}<h1>{child.student.name}</h1><p>Class : {child.student.class_name}-{child.student.section} · Roll No. {child.student.roll_no || "—"}</p></div></div>}
            {tab === "home" && (<>
              <div className="erp-home" data-testid={`portal-home-${child.student.admission_no}`}>
                <div className={`fees ${child.fees.overdue > 0 ? "bad" : child.fees.outstanding > 0 ? "warn" : "good"}`} data-testid="portal-home-fees" onClick={() => go({ tab: "fees" })}><span>Fees Due</span><b>{money(child.fees.outstanding)}</b>
                  <small>{child.fees.overdue > 0 ? `${money(child.fees.overdue)} overdue since ${shortDate(child.fees.overdue_since)}` : child.fees.outstanding > 0 ? `Next due on ${shortDate(child.fees.next_due)}` : child.fees.total ? "All fees paid. Thank you!" : "No fees set for this class yet"}</small></div>
                <div className={`today ${child.today.status === "P" ? "good" : child.today.status === "A" ? "bad" : ""}`} data-testid="portal-home-today" onClick={() => go({ tab: "attendance" })}><span>Today's Attendance</span><b>{child.today.status === "P" ? "Present" : child.today.status === "A" ? "Absent" : "Not marked yet"}</b><small>{shortDate(child.today.date)}</small></div>
                <div className="result" data-testid="portal-home-result" onClick={() => go({ tab: "results" })}><span>Latest Result</span><b>{child.latest_result ? `${child.latest_result.percent}%` : "—"}</b><small>{child.latest_result ? `${child.latest_result.exam} · ${child.latest_result.got} / ${child.latest_result.max} in ${child.latest_result.subjects} subjects` : "No results yet"}</small></div>
              </div>
              <div className="ap-tiles three">{TILES.map(([k, label, Icon, tone]) => <button key={k} className={tone} onClick={() => go({ tab: k })} data-testid={`parent-tile-${k}`}><Icon size={28} /><span>{label}</span>{k === "notices" && unreadNotices > 0 && <i>{unreadNotices}</i>}</button>)}</div>
              {extra.group_url && <a className="erp-btn ap-wide wa" href={extra.group_url} target="_blank" rel="noreferrer" data-testid="parent-whatsapp-group"><MessageCircle size={18} /> Open {child.student.class_name}-{child.student.section} WhatsApp Group</a>}
            </>)}
            {tab === "attendance" && <Attendance child={child} extra={extra} />}
            {tab === "results" && <Results child={child} />}
            {tab === "homework" && <Homework child={child} />}
            {tab === "notices" && <><Card title="School Notices" icon={Megaphone} testid="parent-notices"><NoticeList notices={notices.data.notices} onRead={readNotice} /></Card>
              {extra.group_url && <a className="erp-btn ap-wide wa" href={extra.group_url} target="_blank" rel="noreferrer" data-testid="parent-notices-whatsapp-group"><MessageCircle size={18} /> Open WhatsApp Group</a>}</>}
            {tab === "messages" && <Messages child={child} extra={extra} thread={params.get("thread")} go={go} />}
            {tab === "fees" && <Fees child={child} pay={extras.data.pay} />}
            {tab === "van" && <ParentVan studentId={child.student.id} />}
            {tab === "timetable" && <Timetable extra={extra} />}
            {tab === "profile" && <Profile child={child} me={me} go={go} />}
            {tab === "notifications" && <Card><NotificationCentre /></Card>}
          </section>)}
      </main>
      {child && <nav className="erp-bottom ap-nav" data-testid="parent-bottom-nav">{[["home", "Home", Home], ["notices", "Notices", Megaphone], ["messages", "Messages", MessageSquare], ["notifications", "Alerts", BellIcon], ["profile", "Profile", User]].map(([k, label, Icon]) => (
        <Link key={k} to={k === "home" ? "/erp" : `/erp?tab=${k}`} replace className={tab === k ? "active" : ""} data-testid={`parent-nav-${k}`}><Icon size={20} /><span>{label}</span></Link>))}</nav>}
      <footer className="ap-footer"><b>School of Ethics, Kangaon</b><em>Generation Making</em></footer>
    </div><Toaster position="top-center" richColors /></div>
  );
}

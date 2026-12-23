import { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { User, UserPlus, Megaphone, BarChart3, Bell as BellIcon, CalendarCheck, CheckCircle2, FileText, MessageSquare, ScanFace, UserCheck, Users, Wallet, Bus } from "lucide-react";
import { toast } from "sonner";
import { classOptions, errorText, firstClass, sectionOptions, shortDate, useApi, useLoad } from "@/erp/api";
import { BlobImg, NotificationCentre, when } from "@/erp/AppCommon";
import { Selfie } from "@/erp/StaffAttendance";
import { Card, Empty, Loading, PageHead, ClassOptions } from "@/erp/ui";

const clock = (iso) => new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });

// ---------- Teacher Dashboard (phone home for teachers and office staff) ----------
export function TeacherHome() {
  const { can } = useOutletContext();
  const { data, error } = useLoad("/app/home");
  if (!data) return <Loading error={error} />;
  const tiles = [
    can("attendance:write") && ["/erp/face-attendance", "Mark Student Attendance", Users, "blue"],
    can("selfattendance:mark") && ["/erp/my-attendance", "Mark My Self Attendance", UserCheck, "green"],
    ["/erp/requests", can("request:decide") ? "Leave & Requests to Decide" : "Leave & Other Requests", FileText, "orange", data.to_decide || data.pending_requests],
    can("fee:collect") && ["/erp/collect-fee", "Collect Fees", Wallet, "green"],
    can("transport:read") && ["/erp/van-tracking", "Van Tracking", Bus, "blue"],
    can("notice:send") && ["/erp/communication", "Notices & Messages", MessageSquare, "violet"],
    can("field:work") && ["/erp/field", "Survey & Mobilization", Megaphone, "green"],
    can("field:work") && ["/erp/enquiry", "Generate Enquiry", UserPlus, "orange"],
    can("attendance:read") && ["/erp/attendance/report", "Attendance Reports", BarChart3, "blue"],
    ["/erp/profile", "My Profile", User, "violet"],
    ["/erp/notifications", "Notification Centre", BellIcon, "orange", data.unread],
  ].filter(Boolean);
  return (
    <div className="ap-screen" data-testid="teacher-home">
      <div className="ap-banner navy-only" style={{ backgroundImage: 'url("https://customer-assets-4nw71qhi.emergentagent.net/job_school-of-ethics--5xzac5iv/artifacts/0018d6f4c340cca6_WhatsApp%20Image%202026-12-08%20at%203.48.50%20PM.jpeg")' }}><p>“Education for a<br />Better Tomorrow”</p></div>
      <div className="ap-profile"><BlobImg path={data.has_photo ? "/app/my-photo" : ""} name={data.name} className="lg" /><div><h1 data-testid="teacher-home-name">{data.name}</h1><p>{data.designation}{data.employee_no && ` - Emp. ID: ${data.employee_no}`}</p></div></div>
      <div className="ap-tiles">{tiles.map(([to, label, Icon, tone, count]) => <Link key={to} to={to} className={tone} data-testid={`teacher-tile-${to.split("/").pop()}`}><Icon size={28} /><span>{label}</span>{count > 0 && <i>{count}</i>}</Link>)}</div>
      <Card title="Today's Overview" icon={CalendarCheck} testid="teacher-home-overview">
        <dl className="ap-overview"><div><dt>Date</dt><dd>{shortDate(data.date)}</dd></div><div><dt>My Classes</dt><dd>{data.classes}</dd></div><div><dt>Students</dt><dd>{data.students}</dd></div>
          <div><dt>Attendance</dt><dd>{data.percent === null ? "Not marked yet" : `${data.percent}% (${data.present} of ${data.marked})`}</dd></div>
          <div><dt>My Check-In</dt><dd>{data.self?.in ? clock(data.self.in) : "—"}</dd></div><div><dt>My Check-Out</dt><dd>{data.self?.out ? clock(data.self.out) : "—"}</dd></div></dl>
      </Card>
    </div>
  );
}

// ---------- Student face attendance: register each face once, then scan to check in / check out ----------
function StudentCard({ s, face, children }) {
  return (
    <Card title="Student Details" testid="face-result">
      <div className="ap-profile"><BlobImg path={face ? `/app/student-faces/${s.id}/photo` : s.photo_file_id ? `/app/student-photo/${s.id}` : ""} name={s.name} className="lg" />
        <div><h1 data-testid="face-result-name">{s.name}</h1><p>Roll No: {s.roll_no || "—"} | {s.class_name} - {s.section}</p></div></div>
      <dl className="erp-dl" style={{ marginTop: 0 }}><div><dt>Admission No.</dt><dd>{s.admission_no || "—"}</dd></div><div><dt>Father's Name</dt><dd>{s.father_name || "—"}</dd></div><div><dt>Mobile</dt><dd>{s.mobile || "—"}</dd></div></dl>
      {children}
    </Card>
  );
}

function RegisterFaces({ cls }) {
  const api = useApi();
  const { data, error, reload } = useLoad(`/app/student-faces?${new URLSearchParams(cls)}`);
  const [who, setWho] = useState(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  if (!data) return <Loading error={error} />;
  const shot = async (blob) => {
    setBusy(true);
    const fd = new FormData();
    fd.append("file", blob, "face.jpg");
    try { const out = await api("post", `/app/student-faces/${who.id}`, fd); toast.success(`Face of ${who.name} registered`); setDone(out.student); setWho(null); reload(); } catch (err) { toast.error(errorText(err)); }
    setBusy(false);
  };
  if (who) return <Card title={`Register Face · ${who.name}`} testid="face-register-camera"><Selfie facing="environment" hint="Position the student's face in the oval. Only this student should be visible." label="Save Student Face" busy={busy} onShot={shot} onCancel={() => setWho(null)} /></Card>;
  return (
    <>
      {done && <StudentCard s={done} face><p className="ap-ok" data-testid="face-register-status"><CheckCircle2 size={22} /><span><b>Face Registered</b>This student can now be scanned for attendance.</span></p></StudentCard>}
      <Card className="flush" title={`${data.registered} of ${data.total} faces registered`} testid="face-register-list">
        {data.students.length ? <ul className="ap-rows">{data.students.map((s) => <li key={s.id} data-testid={`face-student-${s.admission_no}`}>
          <BlobImg path={s.face_registered_at ? `/app/student-faces/${s.id}/photo` : s.photo_file_id ? `/app/student-photo/${s.id}` : ""} name={s.name} />
          <span><b>{s.name}</b><small>Roll {s.roll_no || "—"}{s.face_registered_at ? ` · registered ${shortDate(s.face_registered_at)}` : ""}</small></span>
          {s.face_registered_at ? <em className="erp-badge active">Registered</em> : <button className="erp-btn sm" onClick={() => { setDone(null); setWho(s); }} data-testid={`face-register-${s.admission_no}`}><ScanFace size={14} /> Register</button>}</li>)}</ul>
          : <Empty>No students in this class.</Empty>}
      </Card>
      <p className="erp-note">A face is registered once. If it must be changed, the office resets it in Attendance → Student Records &amp; Settings.</p>
    </>
  );
}

const SCAN = { in: ["Checked In", "Marked present"], out: ["Checked Out", "Leaving time saved"], already_in: ["Already Checked In", "Scan again at leaving time to check out"], complete: ["Attendance Complete", "Checked in and out today"] };
export function FaceAttendance() {
  const { meta } = useOutletContext();
  const api = useApi();
  const [cls, setCls] = useState(firstClass(meta));
  const [tab, setTab] = useState("scan");
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const scan = async (blob) => {
    setBusy(true);
    const fd = new FormData();
    fd.append("class_name", cls.class_name); fd.append("section", cls.section); fd.append("file", blob, "scan.jpg");
    try { setResult(await api("post", "/app/face-attendance", fd)); setScanning(false); } catch (err) { toast.error(errorText(err)); }
    setBusy(false);
  };
  if (!cls.class_name) return <Empty>No class is assigned to you yet. Ask the administrator to add your classes in Teachers &amp; Staff.</Empty>;
  return (
    <div className="ap-screen" data-testid="face-attendance">
      <PageHead icon={ScanFace} title="Mark Student Attendance" text="Register each student's face once, then scan to check in and check out"><Link className="erp-btn ghost" to="/erp/attendance" data-testid="face-view-attendance">View Attendance</Link></PageHead>
      <div className="erp-filters"><select value={cls.class_name} onChange={(e) => { setCls({ class_name: e.target.value, section: sectionOptions(meta, e.target.value)[0] }); setResult(null); }} data-testid="face-class-select"><ClassOptions meta={meta} only={classOptions(meta)} /></select>
        <select value={cls.section} onChange={(e) => { setCls({ ...cls, section: e.target.value }); setResult(null); }} data-testid="face-section-select">{sectionOptions(meta, cls.class_name).map((s) => <option key={s}>{s}</option>)}</select></div>
      <div className="erp-tabs" role="tablist"><button role="tab" className={tab === "scan" ? "on" : ""} onClick={() => setTab("scan")} data-testid="face-tab-scan">Face Attendance</button>
        <button role="tab" className={tab === "register" ? "on" : ""} onClick={() => { setTab("register"); setScanning(false); }} data-testid="face-tab-register">Register Faces</button></div>
      {tab === "register" ? <RegisterFaces cls={cls} key={`${cls.class_name}-${cls.section}`} /> : <>
        <Card>
          {scanning ? <Selfie facing="environment" hint="Position the student's face in the frame. Only one face should be visible." label="Scan Student Face" busy={busy} onShot={scan} onCancel={() => setScanning(false)} />
            : <button className="erp-btn ap-wide" onClick={() => setScanning(true)} data-testid="face-scan-button"><ScanFace size={18} /> {result ? "Scan Next Student" : "Scan Student Face"}</button>}
          <p className="erp-note" style={{ marginTop: 12 }}>The first scan of the day is the check-in and marks the student present. A scan at leaving time is the check-out. Only students with a registered face can be scanned.</p>
        </Card>
        {result && <StudentCard s={result.student} face>
          <p className="ap-ok" data-testid="face-result-status"><CheckCircle2 size={22} /><span><b>{SCAN[result.kind][0]}</b>{SCAN[result.kind][1]}</span></p>
          <dl className="erp-dl" style={{ marginTop: 0 }}><div><dt>Check In</dt><dd data-testid="face-result-in">{result.check_in ? when(result.check_in) : "—"}</dd></div><div><dt>Check Out</dt><dd data-testid="face-result-out">{result.check_out ? when(result.check_out) : "—"}</dd></div></dl>
          {result.whatsapp !== "off" && <p className="erp-note" data-testid="face-result-whatsapp">{result.whatsapp === "queued" ? "WhatsApp message sent to the parent." : "WhatsApp is not connected yet, so no message was sent to the parent."}</p>}
          <p className="erp-note">{result.present} of {result.total} students present · {result.registered} faces registered in this class.</p>
        </StudentCard>}
      </>}
    </div>
  );
}

export function NotificationsPage() {
  return <div><PageHead icon={BellIcon} title="Notification Centre" text="Notices, messages, approvals and alerts" /><Card><NotificationCentre /></Card></div>;
}

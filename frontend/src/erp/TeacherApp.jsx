import { useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { User, UserPlus, Megaphone, BarChart3, Bell as BellIcon, CalendarCheck, CheckCircle2, FileText, MessageSquare, ScanFace, UserCheck, Users } from "lucide-react";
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

// ---------- Mark Student Attendance by scanning the student's face ----------
export function FaceAttendance() {
  const { meta } = useOutletContext();
  const api = useApi();
  const [cls, setCls] = useState(firstClass(meta));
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
      <PageHead icon={ScanFace} title="Mark Student Attendance" text="Scan a student's face to mark them present today"><Link className="erp-btn ghost" to="/erp/attendance" data-testid="face-view-attendance">View Attendance</Link></PageHead>
      <Card>
        <div className="erp-filters"><select value={cls.class_name} onChange={(e) => { setCls({ class_name: e.target.value, section: sectionOptions(meta, e.target.value)[0] }); setResult(null); }} data-testid="face-class-select"><ClassOptions meta={meta} only={classOptions(meta)} /></select>
          <select value={cls.section} onChange={(e) => { setCls({ ...cls, section: e.target.value }); setResult(null); }} data-testid="face-section-select">{sectionOptions(meta, cls.class_name).map((s) => <option key={s}>{s}</option>)}</select></div>
        {scanning ? <Selfie facing="environment" hint="Position the student's face in the frame. Only one face should be visible." label="Scan Student Face" busy={busy} onShot={scan} onCancel={() => setScanning(false)} />
          : <button className="erp-btn ap-wide" onClick={() => setScanning(true)} data-testid="face-scan-button"><ScanFace size={18} /> {result ? "Scan Next Student" : "Scan Student Face"}</button>}
        <p className="erp-note" style={{ marginTop: 12 }}>The face is matched with the photo saved on each student's record. Students without a photo are marked from the normal Attendance screen.</p>
      </Card>
      {result && (
        <Card title="Student Details" testid="face-result">
          <div className="ap-profile"><BlobImg path={result.student.photo_file_id ? `/app/student-photo/${result.student.id}` : ""} name={result.student.name} className="lg" /><div><h1>{result.student.name}</h1><p>Roll No: {result.student.roll_no || "—"} | {result.student.class_name}-{result.student.section}</p></div></div>
          <p className="ap-ok" data-testid="face-result-status"><CheckCircle2 size={22} /><span><b>Present Today</b>{result.already ? "Already marked present" : `Marked at ${when(result.marked_at)}`}</span></p>
          <p className="erp-note">{result.present} of {result.total} students present · {result.with_photo} students have a photo that can be scanned.</p>
        </Card>)}
    </div>
  );
}

export function NotificationsPage() {
  return <div><PageHead icon={BellIcon} title="Notification Centre" text="Notices, messages, approvals and alerts" /><Card><NotificationCentre /></Card></div>;
}

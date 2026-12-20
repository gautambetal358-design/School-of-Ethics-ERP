import { Link, Navigate, useOutletContext } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, Cell, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AlertCircle, BarChart3, CheckCircle2, Coins, GraduationCap, Inbox, Star, UserCog, Users, Wallet, Zap } from "lucide-react";
import { toast } from "sonner";
import { errorText, money, timeAgo, useApi, useLoad } from "@/erp/api";
import { Card, Empty, Kpi, Loading } from "@/erp/ui";

const greeting = () => { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; };
const shortClass = (name) => name.replace("Class ", "");

function SampleBanner({ onRemoved }) {
  const api = useApi();
  const { can } = useOutletContext();
  const remove = async () => {
    if (!window.confirm("Remove all sample students with their sample payments, attendance and marks? Records you added yourself are kept.")) return;
    try { const r = await api("delete", "/sample-data"); toast.success(`${r.removed_students} sample students removed`); onRemoved(); } catch (err) { toast.error(errorText(err)); }
  };
  return (
    <div className="erp-banner" data-testid="sample-data-banner">
      <span><b>Sample data:</b> the students named with admission numbers starting “SAMPLE/” and their fees, attendance and marks are demo records, not real school records.</span>
      {can("sample:delete") && <button className="erp-btn ghost" onClick={remove} data-testid="remove-sample-data-button">Remove sample data</button>}
    </div>
  );
}

function Notifications() {
  const { data } = useLoad("/notifications");
  if (!data?.length) return null;
  return <div className="erp-notifs" data-testid="dashboard-notifications">{data.map((n) => <Link key={n.link} to={n.link} className={n.link.startsWith("/erp/certificates") ? "cert" : ""} data-testid={`notification-${n.link.split("/").pop().replace(/[?=]/g, "-")}`}><b>{n.count}</b> {n.text}</Link>)}</div>;
}

export default function Dashboard() {
  const { can } = useOutletContext();
  return can("dashboard:read") ? <AdminDashboard /> : <Navigate to={can("request:create") ? "/erp/home" : "/erp/my-attendance"} replace />;
}

function AdminDashboard() {
  const { me, meta } = useOutletContext();
  const { data, error, reload } = useLoad("/dashboard");
  if (!data) return <Loading error={error} />;
  const collectedPct = data.fee_collected + data.fee_outstanding ? Math.round((data.fee_collected * 100) / (data.fee_collected + data.fee_outstanding)) : 0;
  const pie = [{ name: "Collected", value: data.fee_collected }, { name: "Pending", value: data.fee_outstanding }];
  return (
    <div data-testid="erp-dashboard">
      <div className="erp-greet"><h1 data-testid="erp-page-title">{greeting()}, {me.name?.split(" ")[0] || "Admin"}!</h1><p>Here’s what’s happening at your school today.</p></div>
      <Notifications />
      {meta.has_sample && <SampleBanner onRemoved={() => window.location.reload()} />}
      <div className="erp-kpis">
        <Kpi icon={Users} label="Total Students" value={data.total_students} tone="purple solid" testid="kpi-total-students" />
        <Kpi icon={UserCog} label="ERP Users" value={data.staff_users} tone="blue solid" testid="kpi-staff-users" />
        <Kpi icon={CheckCircle2} label="Present Today" value={data.present_today} tone="teal solid" testid="kpi-present-today" />
        <Kpi icon={AlertCircle} label="Absent Today" value={data.absent_today} tone="orange solid" testid="kpi-absent-today" />
        <Kpi icon={BarChart3} label="Attendance" value={data.attendance_percent === null ? "Not marked" : `${data.attendance_percent}%`} tone="green solid" testid="kpi-attendance" />
        <Kpi icon={Wallet} label="Fee Collection" value={money(data.fee_collected)} tone="pink solid" testid="kpi-fee-collection" />
        <Kpi icon={Coins} label="Outstanding Fees" value={money(data.fee_outstanding)} tone="indigo solid" testid="kpi-fee-outstanding" />
        <Kpi icon={Star} label="New Admissions" value={data.new_admissions} hint="last 30 days" tone="cyan solid" testid="kpi-new-admissions" />
      </div>
      <div className="erp-grid three">
        <Card title="Student Enrollment" icon={GraduationCap} testid="chart-enrollment">
          {data.enrollment.length ? <ResponsiveContainer width="100%" height={230}>
            <BarChart data={data.enrollment.map((e) => ({ ...e, label: shortClass(e.class_name) }))}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#dcebf8" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={0} angle={-35} textAnchor="end" height={50} /><YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={28} />
              <Tooltip /><Bar dataKey="count" name="Students" fill="#1583d8" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer> : <Empty>No students yet.</Empty>}
        </Card>
        <Card title="Attendance Trend" icon={BarChart3} testid="chart-attendance">
          {data.attendance_trend.length ? <ResponsiveContainer width="100%" height={230}>
            <LineChart data={data.attendance_trend.map((t) => ({ ...t, label: t.date.slice(5).split("-").reverse().join("/") }))}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#dcebf8" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis domain={[0, 100]} tick={{ fontSize: 11 }} width={34} unit="%" />
              <Tooltip /><Line type="monotone" dataKey="percent" name="Present" stroke="#1583d8" strokeWidth={3} dot={{ r: 4 }} />
            </LineChart>
          </ResponsiveContainer> : <Empty>No attendance marked yet.</Empty>}
        </Card>
        <Card title="Fee Collection" icon={Wallet} testid="chart-fees">
          <div className="erp-donut">
            <ResponsiveContainer width="100%" height={200}>
              <PieChart><Pie data={pie} dataKey="value" innerRadius={62} outerRadius={88} paddingAngle={2}><Cell fill="#3b82f6" /><Cell fill="#f7b267" /></Pie><Tooltip formatter={(v) => money(v)} /></PieChart>
            </ResponsiveContainer>
            <div className="erp-donut-center"><b>{`${collectedPct}%`}</b><span>Collected</span></div>
          </div>
          <div className="erp-legend"><span><i style={{ background: "#3b82f6" }} />Collected <b>{money(data.fee_collected)}</b></span><span><i style={{ background: "#f7b267" }} />Pending <b>{money(data.fee_outstanding)}</b></span></div>
        </Card>
      </div>
      <div className="erp-grid two">
        <Card title="Recent Activities" icon={Zap} testid="recent-activities">
          {data.activities.length ? <ul className="erp-list">{data.activities.map((a) => <li key={a.id}><i className={`dot ${a.kind}`} /><div><b>{a.text}</b><span>{timeAgo(a.created_at)}</span></div></li>)}</ul> : <Empty>Nothing yet.</Empty>}
        </Card>
        <Card title="Latest Website Enquiries" icon={Inbox} testid="recent-enquiries">
          {data.enquiries.length ? <ul className="erp-list">{data.enquiries.map((e) => <li key={e.created_at + e.phone}><i className="dot enquiry" /><div><b>{e.name} · {e.programme}</b><span>{e.phone} · {timeAgo(e.created_at)}</span></div></li>)}</ul> : <Empty>No enquiries yet.</Empty>}
        </Card>
      </div>
    </div>
  );
}

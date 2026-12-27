import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Show, UserButton, useClerk } from "@clerk/react";
import { ArrowLeft, Banknote, Bus, Bell as BellIcon, LayoutGrid as MoreIcon, User, Award, IdCard, FileText, Megaphone, MessageSquare, Smartphone, BookOpen, Settings as SettingsIcon, BarChart3, Briefcase, LayoutGrid, CalendarCheck, ClipboardList, Inbox, Crown, Home, MapPin, Menu, ScanFace, Search, X, UserCog, Users, Wallet } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { useApi, useLoad } from "@/erp/api";
import { syncAttendanceQueue } from "@/erp/offlineAttendance";
import { Loading, LOGO } from "@/erp/ui";
import { chooseYear } from "@/erp/api";
import { ParentApp } from "@/erp/ParentApp";
import { DriverApp } from "@/erp/DriverApp";

import { Bell } from "@/erp/AppCommon";
import { InstallButton } from "@/erp/Install";

const LINKS = [
  ["/erp/home", "My Home", Smartphone, "request:create"],
  ["/erp/my-attendance", "Check-In / Out", ScanFace, "selfattendance:mark"],
  ["/erp", "Dashboard", Home, "dashboard:read"],
  ["/erp/admissions", "Admissions", Inbox, "admission:read"],
  ["/erp/students", "Students", Users, "student:read"],
  ["/erp/staff", "Teachers & Staff", Briefcase, "staffmember:read"],
  ["/erp/id-cards", "ID Cards", IdCard, "student:write"],
  ["/erp/certificates", "Certificates", Award, "certificate:apply|certificate:decide"],
  ["/erp/attendance", "Attendance", CalendarCheck, "attendance:read"],
  ["/erp/staff-attendance", "Staff Attendance", MapPin, "staffattendance:read"],
  ["/erp/requests", "Leave & Requests", FileText, "request:create|request:decide"],
  ["/erp/communication", "Communication", MessageSquare, "notice:send"],
  ["/erp/payroll", "Payroll & Expenses", Banknote, "payroll:read"],
  ["/erp/modules", "More Modules", LayoutGrid, "register:read|report:read|student:read|user:manage|admission:read|marks:read|fee:read|field:work|field:report|transport:read"],
];

function Shell() {
  const navigate = useNavigate();
  const api = useApi();
  const { signOut } = useClerk();
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const updateConnection = () => setOnline(navigator.onLine);
    window.addEventListener("online", updateConnection);
    window.addEventListener("offline", updateConnection);
    return () => {
      window.removeEventListener("online", updateConnection);
      window.removeEventListener("offline", updateConnection);
    };
  }, []);
  const { pathname } = useLocation();
  useEffect(() => {
    const idleLimit = 10 * 60 * 1000;
    let lastActivity = Date.now();
    let timeoutId;

    const checkIdle = () => {
      const remaining = idleLimit - (Date.now() - lastActivity);
      if (remaining > 0) {
        timeoutId = window.setTimeout(checkIdle, remaining);
      } else if (navigator.onLine) {
        void signOut({ redirectUrl: "/sign-in" });
      } else {
        // Keep the signed-in screen available offline; the local attendance queue is preserved.
        timeoutId = window.setTimeout(checkIdle, 10 * 1000);
      }
    };

    const recordActivity = () => {
      lastActivity = Date.now();
      window.clearTimeout(timeoutId);
      timeoutId = window.setTimeout(checkIdle, idleLimit);
    };

    const checkOnReconnect = () => {
      // Give the offline sync queue time after reconnecting before the idle timer can sign out.
      recordActivity();
    };

    const events = ["mousemove", "mousedown", "keydown", "touchstart", "scroll", "click"];
    events.forEach((event) => window.addEventListener(event, recordActivity, { passive: true }));
    window.addEventListener("online", checkOnReconnect);
    timeoutId = window.setTimeout(checkIdle, idleLimit);

    return () => {
      window.clearTimeout(timeoutId);
      events.forEach((event) => window.removeEventListener(event, recordActivity));
      window.removeEventListener("online", checkOnReconnect);
    };
  }, [signOut]);
  const { data: me, error } = useLoad("/me");
  useEffect(() => {
    if (!me?.user_id) return undefined;
    const syncPendingAttendance = () => {
      if (navigator.onLine) void syncAttendanceQueue(api, me.user_id);
    };
    syncPendingAttendance();
    window.addEventListener("online", syncPendingAttendance);
    const retryTimer = window.setInterval(syncPendingAttendance, 30 * 1000);
    return () => {
      window.removeEventListener("online", syncPendingAttendance);
      window.clearInterval(retryTimer);
    };
  }, [api, me?.user_id]);
  const { data: meta } = useLoad(me && !["pending", "driver"].includes(me.role) ? "/meta" : "");
  if (!me) return <Loading error={error} />;
  if (me.role === "pending") return <ParentApp me={me} />;
  if (me.role === "driver") return <DriverApp me={me} />;
  if (!meta) return <Loading />;
  const links = LINKS.filter(([, , , perm]) => perm.split("|").some((p) => me.perms.includes(p)));
  const can = (perm) => me.perms.includes(perm);
  const phoneApp = me.role === "teacher" && window.matchMedia("(max-width: 900px)").matches;  // teachers' phone screens use the navy and gold app look
  const inner = !["/erp", "/erp/", "/erp/home"].includes(pathname);  // phone app: inner screens show Back + the page title in the top bar
  const search = (event) => { event.preventDefault(); navigate(`/erp/students?q=${encodeURIComponent(query)}`); };
  return (
    <div className={`erp${phoneApp ? " ap-navy" : ""}`} data-testid="erp-shell">
      <aside className="erp-side">
        <Link to="/erp" className="erp-brand" data-testid="erp-brand-logo"><img src={LOGO} alt="School of Ethics" /></Link>
        <nav>
          {links.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === "/erp"} data-testid={`erp-nav-${label.toLowerCase().split(" ")[0]}`} title={label}><Icon size={18} /><span>{label}</span></NavLink>
          ))}
        </nav>
        <div className="erp-role" data-testid="erp-role-badge"><Crown size={18} /><div><b>{me.name || me.email}</b><span>{{ admin: "Administrator", principal: "Principal", staff: "Office staff", teacher: "Teacher" }[me.role]}</span></div></div>
      </aside>
      <div className="erp-main">
        <header className="erp-top">
          {phoneApp && (inner ? <><button type="button" className="erp-icon" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate("/erp/home"))} aria-label="Back" data-testid="app-back-button"><ArrowLeft size={20} /></button><b id="ap-page-title" className="ap-page-title" data-testid="app-page-title" /></>
            : <><img src={LOGO} alt="School of Ethics" className="ap-logo" /><span className="ap-school"><b>School of Ethics, Kangaon</b><small>Learn • Grow • Excel</small></span></>)}
          <form onSubmit={search} className="erp-search" style={can("student:read") ? undefined : { visibility: "hidden" }}><Search size={18} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search students by name, roll or admission no…" data-testid="erp-global-search" /></form>
          <label className="erp-year" title="Academic year shown on every screen"><span>Academic Year</span>
            <select value={meta.academic_year} onChange={(e) => chooseYear(e.target.value, meta.current_year)} data-testid="erp-year-select">{meta.years.map((y) => <option key={y} value={y}>{y}{y === meta.current_year ? " (current)" : ""}</option>)}</select></label>
          <InstallButton /><Link to="/" className="erp-site-link" data-testid="erp-view-website">View website</Link><Bell />
          <UserButton />
        </header>
        <main className="erp-content">
          {!online && <div role="status" className="erp-note" style={{ marginBottom: 16, border: "1px solid #f59e0b", background: "#fff7ed", color: "#9a3412" }}>Offline: showing data saved on this device. Some actions still need internet.</div>}
          <Outlet context={{ me, meta, can }} />
        </main>
        {phoneApp && !inner && <footer className="ap-footer"><b>School of Ethics, Kangaon</b><em>Generation Making</em></footer>}
        <footer className="erp-foot">© 2026 School of Ethics. All rights reserved.</footer>
      </div>
      <nav className="erp-bottom" data-testid="erp-bottom-nav">
        {(phoneApp ? [["/erp/home", "Home", Home], ["/erp/notifications", "Notifications", BellIcon], ["/erp/profile", "Profile", User]] : links.slice(0, 4)).map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === "/erp"} onClick={() => setMenu(false)}><Icon size={20} /><span>{label.split(" ")[0]}</span></NavLink>)}
        {links.length > 4 && <button type="button" className={menu ? "active" : ""} onClick={() => setMenu(!menu)} data-testid="erp-mobile-menu-button">{phoneApp ? <MoreIcon size={20} /> : <Menu size={20} />}<span>{phoneApp ? "More" : "Menu"}</span></button>}
      </nav>
      {menu && (
        <div className="erp-sheet" onClick={() => setMenu(false)} data-testid="erp-mobile-menu">
          <div onClick={(e) => e.stopPropagation()}>
            <header><img src={LOGO} alt="School of Ethics" /><button type="button" onClick={() => setMenu(false)} aria-label="Close menu"><X size={20} /></button></header>
            <div className="erp-sheet-grid">{links.map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === "/erp"} onClick={() => setMenu(false)} data-testid={`erp-menu-${label.toLowerCase().split(" ")[0]}`}><Icon size={22} /><span>{label}</span></NavLink>)}</div>
            <InstallButton className="erp-btn" />
          </div>
        </div>
      )}
      <Toaster position="top-right" richColors />
    </div>
  );
}

export default function ErpLayout() {
  return (
    <>
      <Show when="signed-in"><Shell /></Show>
      <Show when="signed-out"><Navigate to="/sign-in" replace /></Show>
    </>
  );
}

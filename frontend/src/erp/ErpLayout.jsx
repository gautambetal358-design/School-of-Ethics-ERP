import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { Show, UserButton, useClerk } from "@clerk/react";
import { ArrowLeft, Banknote, Bus, Bell as BellIcon, LayoutGrid as MoreIcon, User, Award, IdCard, FileText, Megaphone, MessageSquare, Smartphone, BookOpen, Settings as SettingsIcon, BarChart3, Briefcase, LayoutGrid, CalendarCheck, ClipboardList, Inbox, Crown, Home, MapPin, Menu, ScanFace, Search, X, UserCog, Users, Wallet } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { useApi, useLoad } from "@/erp/api";
import { syncAttendanceQueue } from "@/erp/offlineAttendance";
import { discardMutation, forceSyncMutation, listMutationQueue, syncMutationQueue } from "@/erp/offlineMutations";
import { Loading, LOGO } from "@/erp/ui";
import { chooseYear } from "@/erp/api";
import { ParentApp } from "@/erp/ParentApp";
import { DriverApp } from "@/erp/DriverApp";

import { Bell } from "@/erp/AppCommon";
import { InstallButton } from "@/erp/Install";
import { useOfflineSession, enableOfflineAccess, hasOfflineAccess, rememberOfflineProfile } from "@/components/auth/offlineAccess";

const LINKS = [
  ["/erp/home", "My Home", Smartphone, "request:create"],
  ["/erp/my-attendance", "Check-In / Out", ScanFace, "selfattendance:mark"],
  ["/erp", "Dashboard", Home, "dashboard:read"],
  ["/erp/admissions", "Admissions", Inbox, "admission:read"],
  ["/erp/students", "Students", Users, "student:read"],
  ["/erp/staff", "Teachers & Staff", Briefcase, "staffmember:read"],
  ["/erp/id-cards", "ID Cards", IdCard, "student:write"],
  ["/erp/certificates", "Certificates", Award, "certificate:apply|certificate:decide|certificate:issue"],
  ["/erp/attendance", "Attendance", CalendarCheck, "attendance:read"],
  ["/erp/staff-attendance", "Staff Attendance", MapPin, "staffattendance:read"],
  ["/erp/requests", "Leave & Requests", FileText, "request:create|request:decide"],
  ["/erp/communication", "Communication", MessageSquare, "notice:send"],
  ["/erp/payroll", "Payroll & Expenses", Banknote, "payroll:read"],
  ["/erp/modules", "More Modules", LayoutGrid, "register:read|report:read|student:read|user:manage|admission:read|marks:read|fee:read|field:work|field:report|transport:read"],
  ["/erp/homework", "Homework & Assignment", BookOpen, "dashboard:read|request:create"],
];

function Shell() {
  const offlineSession = useOfflineSession();
  const navigate = useNavigate();
  const api = useApi();
  const { signOut } = useClerk();
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState(false);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [mutationQueue, setMutationQueue] = useState([]);
  const [offlineSettingsOpen, setOfflineSettingsOpen] = useState(false);
  const [offlinePin, setOfflinePin] = useState("");
  const [offlinePinConfirm, setOfflinePinConfirm] = useState("");
  const [offlineSettingsMessage, setOfflineSettingsMessage] = useState("");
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
      } else if (offlineSession?.active) {
        offlineSession.lock();
      } else if (navigator.onLine) {
        void signOut({ redirectUrl: "/sign-in" });
      } else {
        // Existing online sessions remain available while the connection is temporarily down.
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
  }, [signOut, offlineSession]);
  const { data: loadedMe, error } = useLoad("/me");
  const me = offlineSession?.me || loadedMe;
  const { data: loadedMeta } = useLoad(me && !["pending", "driver"].includes(me.role) ? "/meta" : "");
  const meta = offlineSession?.meta || loadedMeta;
  useEffect(() => {
    if (!offlineSession && me?.user_id && meta) rememberOfflineProfile(me, meta);
  }, [offlineSession, me, meta]);
  const refreshMutationQueue = useCallback(async () => {
    if (!me?.user_id) return;
    try { setMutationQueue(await listMutationQueue(me.user_id)); } catch { setMutationQueue([]); }
  }, [me?.user_id]);
  useEffect(() => {
    if (!me?.user_id || offlineSession?.active) return undefined;
    let busy = false;
    const syncPendingChanges = async () => {
      if (!navigator.onLine || busy) return;
      busy = true;
      try {
        await syncAttendanceQueue(api, me.user_id);
        await syncMutationQueue(api, me.user_id);
      } catch {
        // Queued records remain on this device and will retry on the next connection event.
      } finally {
        busy = false;
        await refreshMutationQueue();
      }
    };
    void syncPendingChanges();
    window.addEventListener("online", syncPendingChanges);
    const retryTimer = window.setInterval(syncPendingChanges, 30 * 1000);
    const queueTimer = window.setInterval(refreshMutationQueue, 5 * 1000);
    return () => {
      window.removeEventListener("online", syncPendingChanges);
      window.clearInterval(retryTimer);
      window.clearInterval(queueTimer);
    };
  }, [api, me?.user_id, refreshMutationQueue, offlineSession]);
  const saveOfflineAccess = async (event) => {
    event.preventDefault();
    setOfflineSettingsMessage("");
    if (offlinePin !== offlinePinConfirm) { setOfflineSettingsMessage("PIN entries do not match."); return; }
    try {
      await enableOfflineAccess(offlinePin, me, meta);
      setOfflineSettingsMessage("Offline access is enabled on this PC.");
      setOfflinePin(""); setOfflinePinConfirm("");
    } catch (error) { setOfflineSettingsMessage(error.message || "Could not enable offline access."); }
  };
  const resolveMutation = async (item, action) => {
    try {
      if (action === "apply") {
        if (!navigator.onLine) return;
        await forceSyncMutation(api, item);
      } else {
        await discardMutation(item.operationId);
      }
    } catch {
      // Keep the item visible with its current error if resolution fails.
    } finally {
      await refreshMutationQueue();
    }
  };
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
          {offlineSession?.active ? <button className="erp-btn ghost sm" type="button" onClick={offlineSession.lock}>Lock offline session</button> : <>
            <button className="erp-btn ghost sm" type="button" onClick={() => { setOfflineSettingsMessage(""); setOfflineSettingsOpen(true); }}>{hasOfflineAccess() ? "Offline PIN settings" : "Enable Offline PIN"}</button>
            <UserButton />
          </>}
        </header>
        <main className="erp-content">
          {(!online || offlineSession?.active) && <div role="status" className="erp-note" style={{ marginBottom: 16, border: "1px solid #f59e0b", background: "#fff7ed", color: "#9a3412" }}>{offlineSession?.active ? "Offline PIN session: saved data only. Changes are queued on this PC until online Clerk sign-in is verified." : "Offline: showing data saved on this device. New changes are saved here and will sync when possible."}</div>}
          {mutationQueue.length > 0 && <div className="erp-note" role="status" data-testid="erp-offline-mutation-queue" style={{ marginBottom: 16 }}>
            <b>{mutationQueue.length} saved change(s) waiting to sync</b>
            {mutationQueue.filter((item) => item.status === "conflict" || item.status === "error").map((item) => <div key={item.operationId} style={{ paddingTop: 10 }}>
              <span><b>{item.method.toUpperCase()}</b> {item.path} — {item.status === "conflict" ? `server changed: ${(item.conflictFields || []).join(", ")}` : item.lastError || "needs review"}</span>
              {item.status === "conflict" && <div style={{ marginTop: 6 }}>
                <button className="erp-btn sm" type="button" onClick={() => resolveMutation(item, "apply")}>Apply my saved change</button>{" "}
                <button className="erp-btn ghost sm" type="button" onClick={() => resolveMutation(item, "discard")}>Keep server version</button>
              </div>}
              {item.status === "error" && <button className="erp-btn ghost sm" type="button" onClick={() => resolveMutation(item, "discard")}>Dismiss saved action</button>}
            </div>)}
            {mutationQueue.every((item) => item.status === "pending") && <p>Sync runs automatically after connection returns.</p>}
          </div>}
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
      {offlineSettingsOpen && !offlineSession?.active && <div role="dialog" aria-modal="true" aria-label="Offline PIN settings" className="erp-modal-backdrop"><form className="erp-modal" onSubmit={saveOfflineAccess}>
        <h2>Offline access on this PC</h2><p>Create an 8 to 12 digit PIN. Keep it private; do not send it in chat.</p>
        <label>PIN<input type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{8,12}" minLength={8} maxLength={12} value={offlinePin} onChange={(event) => setOfflinePin(event.target.value)} required /></label>
        <label>Confirm PIN<input type="password" inputMode="numeric" autoComplete="new-password" pattern="[0-9]{8,12}" minLength={8} maxLength={12} value={offlinePinConfirm} onChange={(event) => setOfflinePinConfirm(event.target.value)} required /></label>
        {offlineSettingsMessage && <p role="status">{offlineSettingsMessage}</p>}
        <div className="erp-modal-actions"><button type="button" className="erp-btn ghost" onClick={() => setOfflineSettingsOpen(false)}>Close</button><button className="erp-btn" type="submit">Save PIN</button></div>
        <small>Saved ERP data remains in this browser’s local storage. The PIN does not encrypt files or device storage.</small>
      </form></div>}
      <Toaster position="top-right" richColors />
    </div>
  );
}

function ErpAuthGate() {
  const offlineSession = useOfflineSession();
  if (offlineSession?.active) return <Shell />;
  return <><Show when="signed-in"><Shell /></Show><Show when="signed-out"><Navigate to="/sign-in" replace /></Show></>;
}

export default function ErpLayout() { return <ErpAuthGate />; }

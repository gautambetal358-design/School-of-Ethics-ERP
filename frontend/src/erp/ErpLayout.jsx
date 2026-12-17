import { useState } from "react";
import { Link, Navigate, NavLink, Outlet, useNavigate } from "react-router-dom";
import { Show, UserButton } from "@clerk/react";
import { BarChart3, Briefcase, LayoutGrid, CalendarCheck, ClipboardList, Inbox, Crown, GraduationCap, Home, Search, UserCog, Users, Wallet } from "lucide-react";
import { Toaster } from "@/components/ui/sonner";
import { useLoad } from "@/erp/api";
import { Loading } from "@/erp/ui";

const LINKS = [
  ["/erp", "Dashboard", Home, "dashboard:read"],
  ["/erp/admissions", "Admissions", Inbox, "admission:read"],
  ["/erp/students", "Students", Users, "student:read"],
  ["/erp/staff", "Teachers & Staff", Briefcase, "staffmember:read"],
  ["/erp/attendance", "Attendance", CalendarCheck, "attendance:read"],
  ["/erp/exams", "Examinations", ClipboardList, "marks:read"],
  ["/erp/fees", "Fees & Finance", Wallet, "fee:read"],
  ["/erp/reports", "Reports", BarChart3, "report:read"],
  ["/erp/modules", "More Modules", LayoutGrid, "register:read"],
  ["/erp/users", "Users", UserCog, "user:manage"],
];

const Pending = ({ me }) => (
  <div className="erp-auth" data-testid="erp-pending-screen">
    <h1>Waiting for approval</h1>
    <p>You are signed in as <b>{me.email}</b>, but this account has not been given ERP access yet. Ask the school administrator to approve it on the Users page, then refresh this page.</p>
    <div className="erp-pending-actions"><UserButton /><Link to="/" data-testid="pending-back-to-website">Back to website</Link></div>
  </div>
);

function Shell() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const { data: me, error } = useLoad("/me");
  const { data: meta } = useLoad(me && me.role !== "pending" ? "/meta" : "");
  if (!me) return <Loading error={error} />;
  if (me.role === "pending") return <Pending me={me} />;
  if (!meta) return <Loading />;
  const links = LINKS.filter(([, , , perm]) => me.perms.includes(perm));
  const can = (perm) => me.perms.includes(perm);
  const search = (event) => { event.preventDefault(); navigate(`/erp/students?q=${encodeURIComponent(query)}`); };
  return (
    <div className="erp" data-testid="erp-shell">
      <aside className="erp-side">
        <Link to="/erp" className="erp-brand"><GraduationCap size={30} /><span>School of<br />Ethics</span></Link>
        <nav>
          {links.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === "/erp"} data-testid={`erp-nav-${label.toLowerCase().split(" ")[0]}`}><Icon size={18} /><span>{label}</span></NavLink>
          ))}
        </nav>
        <div className="erp-role" data-testid="erp-role-badge"><Crown size={18} /><div><b>{me.name || me.email}</b><span>{{ admin: "Administrator", staff: "Office staff", teacher: "Teacher" }[me.role]}</span></div></div>
      </aside>
      <div className="erp-main">
        <header className="erp-top">
          <form onSubmit={search} className="erp-search" style={can("student:read") ? undefined : { visibility: "hidden" }}><Search size={18} /><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search students by name, roll or admission no…" data-testid="erp-global-search" /></form>
          <Link to="/" className="erp-site-link" data-testid="erp-view-website">View website</Link>
          <UserButton />
        </header>
        <main className="erp-content"><Outlet context={{ me, meta, can }} /></main>
        <footer className="erp-foot">© 2026 School of Ethics. All rights reserved.</footer>
      </div>
      <nav className="erp-bottom">
        {links.filter(([to]) => links.length <= 5 || !["/erp/exams", "/erp/attendance"].includes(to)).filter(([to]) => !["/erp/users", "/erp/staff", "/erp/reports", "/erp/admissions"].includes(to)).map(([to, label, Icon]) => <NavLink key={to} to={to} end={to === "/erp"}><Icon size={20} /><span>{label.split(" ")[0]}</span></NavLink>)}
      </nav>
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

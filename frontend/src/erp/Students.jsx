import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useSearchParams } from "react-router-dom";
import { Cell, Pie, PieChart, ResponsiveContainer, Tooltip } from "recharts";
import { BarChart3, CheckCircle2, Download, Eye, GraduationCap, PauseCircle, Pencil, Phone, Search, UserPlus, Users, Wallet } from "lucide-react";
import { downloadCsv, useLoad } from "@/erp/api";
import { ActivitiesCard, QuickActions } from "@/erp/Admin";
import { AllYearsSearch } from "@/erp/Promotion";
import { Badge, Card, Empty, Kpi, Loading, PageHead, Photo } from "@/erp/ui";

const COLORS = ["#1583d8", "#3b82f6", "#22b8a7", "#f59e42", "#ec4899", "#38bdf8", "#06b6d4", "#84cc16"];

export default function Students() {
  const { meta, can } = useOutletContext();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [typed, setTyped] = useState(params.get("q") || "");
  const filters = ["q", "class_name", "section", "status"].map((k) => [k, params.get(k) || ""]);
  const { data, error, reload } = useLoad(`/students?${new URLSearchParams(filters)}`);
  const [page, setPage] = useState(1);
  useEffect(() => setPage(1), [params]);
  const setFilter = (key, value) => { const next = new URLSearchParams(params); value ? next.set(key, value) : next.delete(key); setParams(next, { replace: true }); };
  const exportList = () => downloadCsv("students.csv", [["Admission No", "Name", "Class", "Section", "Roll No", "Mobile", "Father", "Mother", "Status"],
    ...data.students.map((s) => [s.admission_no, s.name, s.class_name, s.section, s.roll_no, s.mobile, s.father_name, s.mother_name, s.status])]);
  if (!data) return <Loading error={error} />;
  const PER = 20;
  const pages = Math.max(1, Math.ceil(data.students.length / PER));
  const at = Math.min(page, pages);
  const shown = data.students.slice((at - 1) * PER, at * PER);
  const select = (key, label, options) => (
    <select value={params.get(key) || ""} onChange={(e) => setFilter(key, e.target.value)} data-testid={`students-filter-${key}`}>
      <option value="">{label}</option>{options.map((o) => <option key={o}>{o}</option>)}
    </select>
  );
  return (
    <div data-testid="erp-students">
      <PageHead icon={Users} title="Student Management" text="Manage student records and academic details">
        <button className="erp-btn ghost" onClick={exportList} data-testid="students-export-button"><Download size={16} /> Export List</button>
        {can("promotion:manage") && <Link className="erp-btn ghost" to="/erp/promotion" data-testid="students-promotion-link">Results &amp; Promotion</Link>}
        <Link className="erp-btn" to="/erp/students/new" data-testid="add-student-button"><UserPlus size={16} /> Add New Student</Link>
      </PageHead>
      <div className="erp-kpis four">
        <Kpi icon={GraduationCap} label="Total Students" value={data.stats.total} testid="students-kpi-total" />
        <Kpi icon={CheckCircle2} label="Active" value={data.stats.active} tone="blue" testid="students-kpi-active" />
        <Kpi icon={UserPlus} label="New Admissions" value={data.stats.new_admissions} hint="last 30 days" tone="teal" testid="students-kpi-new" />
        <Kpi icon={PauseCircle} label="On Hold" value={data.stats.on_hold} tone="orange" testid="students-kpi-hold" />
      </div>
      <form className="erp-filters" onSubmit={(e) => { e.preventDefault(); setFilter("q", typed); }}>
        <div className="erp-search"><Search size={18} /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Search by name, roll number…" data-testid="students-search-input" /></div>
        {select("class_name", "All Classes", meta.classes)}{select("section", "All Sections", meta.sections)}{select("status", "All Status", meta.statuses)}
        <button className="erp-btn" type="submit" data-testid="students-search-button">Search</button>
      </form>
      <p className={`erp-yearnote ${meta.academic_year !== meta.current_year ? "past" : ""}`} data-testid="students-year-note">Showing academic year <b>{meta.academic_year}</b>{meta.academic_year === meta.current_year ? " (current)" : " — class, section and roll number are as they were in that year"}. Change it with the Academic Year box at the top.</p>
      <Card className="flush" testid="students-table-card">
        {data.students.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="students-table">
          <thead><tr><th>#</th><th>Student</th><th>Class &amp; Section</th><th>Roll No.</th><th>Contact</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>{shown.map((s, n) => { const i = (at - 1) * PER + n; return (
            <tr key={s.id} data-testid={`student-row-${s.admission_no}`}>
              <td>{i + 1}</td>
              <td><Link to={`/erp/students/${s.id}`} className="erp-person"><Photo fileId={s.photo_file_id} name={s.name} size={40} lazy /><span><b>{s.name}</b><small>{s.admission_no}</small></span></Link></td>
              <td>{s.class_name} - {s.section}</td><td>{s.roll_no || "—"}</td>
              <td><Phone size={13} /> {s.mobile}</td><td><Badge>{s.status}</Badge></td>
              <td className="erp-actions">
                <button title="View profile" onClick={() => navigate(`/erp/students/${s.id}`)} data-testid={`student-view-${s.admission_no}`}><Eye size={16} /></button>
                <button title="Fee details" onClick={() => navigate(`/erp/students/${s.id}/fees`)} data-testid={`student-fees-${s.admission_no}`}><Wallet size={16} /></button>
                <button title="Edit" onClick={() => navigate(`/erp/students/${s.id}/edit`)} data-testid={`student-edit-${s.admission_no}`}><Pencil size={16} /></button>
              </td>
            </tr>); })}</tbody>
        </table></div> : <Empty>No students match these filters.</Empty>}
        {data.students.length > PER && <div className="erp-pager" data-testid="students-pager"><span data-testid="students-page-info">Showing {(at - 1) * PER + 1}–{Math.min(at * PER, data.students.length)} of {data.students.length} students · Page {at} of {pages}</span>
          <div><button className="erp-btn ghost sm" disabled={at === 1} onClick={() => setPage(at - 1)} data-testid="students-prev-page">← Previous</button><button className="erp-btn ghost sm" disabled={at === pages} onClick={() => setPage(at + 1)} data-testid="students-next-page">Next →</button></div></div>}
      </Card>
      <div className="erp-grid two"><ActivitiesCard /><QuickActions students={data.students} onExport={exportList} reload={reload} query={new URLSearchParams(filters.filter(([k]) => k !== "q" && k !== "status")).toString()} /></div>
      <AllYearsSearch />
      <Card title="Class-wise Student Distribution" icon={BarChart3} testid="students-distribution">
        {data.distribution.length ? <div className="erp-dist">
          <div className="erp-donut"><ResponsiveContainer width="100%" height={210}><PieChart><Pie data={data.distribution} dataKey="count" nameKey="class_name" innerRadius={62} outerRadius={92} paddingAngle={2}>{data.distribution.map((d, i) => <Cell key={d.class_name} fill={COLORS[i % COLORS.length]} />)}</Pie><Tooltip /></PieChart></ResponsiveContainer><div className="erp-donut-center"><b>{data.stats.total}</b><span>Total</span></div></div>
          <div className="erp-legend wrap">{data.distribution.map((d, i) => <span key={d.class_name}><i style={{ background: COLORS[i % COLORS.length] }} />{d.class_name} <b>{d.count}</b></span>)}</div>
        </div> : <Empty>No students yet.</Empty>}
      </Card>
    </div>
  );
}

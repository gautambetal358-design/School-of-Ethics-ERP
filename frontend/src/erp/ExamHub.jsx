import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { Bar, BarChart, LabelList, ResponsiveContainer, XAxis, YAxis } from "recharts";
import { ArrowLeft, BarChart3, BookOpen, CalendarDays, Check, CheckCircle2, Clock, Download, Eye, FileText, History, Pencil, Plus, Save, Settings, Star, Trash2, Trophy, Users } from "lucide-react";
import { toast } from "sonner";
import Exams from "@/erp/Exams";
import { errorText, shortDate, timeAgo, useApi, useLoad } from "@/erp/api";
import { Card, Empty, Field, Kpi, Loading, PageHead, ClassOptions } from "@/erp/ui";
import ExamTimetable from "@/erp/ExamTimetable";
const STATUS_TONE = { Completed: "active", Scheduled: "on-hold", Ongoing: "on-hold", Draft: "inactive" };

// ---------- Result details of one student ----------
function ResultDetails({ exam, results }) {
  const [studentId, setStudentId] = useState("");
  const [tab, setTab] = useState("marks");
  const withMarks = results.students.filter((s) => s.result);
  const s =
    results.students.find((x) => x.id === studentId) ||
    withMarks[0] ||
    results.students[0];

  if (!s) {
    return (
      <Card className="panel" title="Result Details" icon={BarChart3} testid="result-details">
        <Empty>No students in {exam.class_name} for {exam.academic_year}.</Empty>
      </Card>
    );
  }

  const grades = s.subjects.reduce((acc, x) => {
    if (x.grade) acc[x.grade] = (acc[x.grade] || 0) + 1;
    return acc;
  }, {});

  return (
    <Card
      className="panel"
      title="Result Details"
      icon={BarChart3}
      testid="result-details"
      action={
        <Link
          className="erp-btn ghost"
          to={`/erp/students/${s.id}/report-card`}
          data-testid="result-download-report"
        >
          <Download size={15} /> Report Card
        </Link>
      }
    >
      <select
        className="ex-pick"
        value={s.id}
        onChange={(e) => setStudentId(e.target.value)}
        data-testid="result-student-select"
      >
        {results.students.map((x) => (
          <option key={x.id} value={x.id}>
            {x.roll_no ? `${x.roll_no}. ` : ""}
            {x.name} ({x.section}){x.result ? ` — ${x.result}` : ""}
          </option>
        ))}
      </select>

      <div className="ex-head">
        <div>
          <h3>{s.name}</h3>
          <p>
            Roll No: {s.roll_no || "—"}
            <br />
            Class: {exam.class_name} - {s.section}
            <br />
            Exam: {exam.name}
            <br />
            Academic Year: {exam.academic_year}
          </p>
        </div>
        <div
          className={`ex-status ${
            s.result === "Pass" ? "good" : s.result === "Fail" ? "bad" : ""
          }`}
          data-testid="result-status"
        >
          <small>Result Status</small>
          <b>{s.result === "Pass" && <CheckCircle2 size={22} />} {s.result || "No marks yet"}</b>
          <span>Total Marks: <b>{s.total} / {s.max}</b></span>
          <span>Percentage: <b>{s.percent == null ? "—" : `${s.percent}%`}</b></span>
        </div>
      </div>

      <div className="erp-tabs small" role="tablist">
        {[
          ["marks", "Subject Marks"],
          ["grades", "Grade Summary"],
          ["remarks", "Remarks"],
        ].map(([key, label]) => (
          <button
            key={key}
            role="tab"
            className={tab === key ? "on" : ""}
            onClick={() => setTab(key)}
            data-testid={`result-tab-${key}`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "marks" && (
        <div className="erp-table-wrap">
          <table className="erp-table compact" data-testid="result-marks-table">
            <thead>
              <tr>
                <th>Subject</th>
                <th>Max Marks</th>
                <th>Obtained Marks</th>
                <th>Grade</th>
              </tr>
            </thead>
            <tbody>
              {s.subjects.map((x) => (
                <tr key={x.subject}>
                  <td>{x.subject}</td>
                  <td>{x.max_marks}</td>
                  <td className={x.passed === false ? "erp-bad" : ""}>{x.marks ?? "—"}</td>
                  <td>{x.grade || "—"}</td>
                </tr>
              ))}
              <tr className="total">
                <td>Total</td>
                <td>{s.max}</td>
                <td>{s.total}</td>
                <td>{s.grade || "—"}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {tab === "grades" &&
        (Object.keys(grades).length ? (
          <div className="erp-chips big">
            {Object.entries(grades).map(([grade, count]) => (
              <span key={grade}>
                Grade {grade}: <b>{count} subject{count > 1 ? "s" : ""}</b>
              </span>
            ))}
            <span>Overall: <b>{s.grade}</b></span>
          </div>
        ) : (
          <Empty>No marks entered yet.</Empty>
        ))}

      {tab === "remarks" && (
        <p className="erp-note" data-testid="result-remarks">
          {!s.result
            ? "Marks are not entered yet."
            : s.result === "Incomplete"
              ? "Marks of some subjects are still to be entered."
              : s.result === "Fail"
                ? `Below ${exam.pass_marks} out of ${exam.total_marks} in: ${s.subjects
                    .filter((x) => x.passed === false)
                    .map((x) => x.subject)
                    .join(", ")}.`
                : s.percent >= 90
                  ? "Outstanding performance. Keep it up!"
                  : s.percent >= 75
                    ? "Very good performance."
                    : s.percent >= 60
                      ? "Good performance, with room to improve."
                      : "Passed. Needs more regular practice."}
        </p>
      )}
    </Card>
  );
}
// ---------- Exam & Result Management ----------
export default function ExamHub() {
  const api = useApi();
  const { can, meta } = useOutletContext();
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") || "exams";
  const { data, error, reload } = useLoad("/exams");
  const [filter, setFilter] = useState("");
  const [picked, setPicked] = useState("");
  const exam = data && (data.exams.find((e) => e.id === picked) || data.exams.find((e) => e.status !== "Draft") || data.exams[0]);
  const { data: results } = useLoad(exam ? `/exams/${exam.id}/results` : "");
  if (!data) return <Loading error={error} />;
  const list = data.exams.filter((e) => !filter || e.status === filter);
  const remove = async (e) => {
    if (!window.confirm(`Delete the exam ${e.name} (${e.class_name})? Marks already entered are kept.`)) return;
    try { await api("delete", `/exams/${e.id}`); toast.success("Exam deleted"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  const publish = async (e) => {
    if (!e.published && !window.confirm(`Publish the result of ${e.name} (${e.class_name})? Parents and students will see the marks on their phone.`)) return;
    try { await api("post", `/exams/${e.id}/publish`, { publish: !e.published }); toast.success(e.published ? "Result hidden from parents" : "Result published to parents"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  const chart = results ? results.subject_average.filter((x) => x.percent != null) : [];
  return (
    <div data-testid="erp-exam-hub">
      <PageHead icon={Trophy} title="Exam & Result Management" text={`Manage examinations and view student results · ${data.academic_year}`}>
        {can("exam:manage") && <Link className="erp-btn" to="/erp/exams/new" data-testid="exam-create-button"><Plus size={16} /> Create New Exam</Link>}</PageHead>
      <div className="erp-kpis four">
        <Kpi icon={FileText} label="Total Exams" value={data.kpis.total} testid="exam-kpi-total" /><Kpi icon={CheckCircle2} label="Completed" value={data.kpis.completed} tone="teal" testid="exam-kpi-completed" />
        <Kpi icon={Clock} label="Upcoming" value={data.kpis.upcoming} tone="orange" testid="exam-kpi-upcoming" /><Kpi icon={Users} label="Students Appeared" value={data.kpis.appeared} tone="blue" testid="exam-kpi-appeared" />
      </div>
      <div className="erp-tabs" role="tablist">{[["exams", "Exam Management", CalendarDays], ["marks", "Marks Entry", Pencil], ["timetable", "Exam Timetable", CalendarDays]].map(([k, label, Icon]) => <button key={k} role="tab" className={tab === k ? "on" : ""} onClick={() => setParams({ tab: k })} data-testid={`exam-tab-${k}`}><Icon size={15} /> {label}</button>)}</div>
      {tab === "marks" ? <Exams /> : tab === "timetable" ? <ExamTimetable /> : <>
        <div className="erp-grid ex">
          <Card className="flush" title="Exams List" testid="exams-card" action={<select value={filter} onChange={(e) => setFilter(e.target.value)} data-testid="exams-status-filter"><option value="">All Exams</option>{["Draft", "Scheduled", "Ongoing", "Completed"].map((x) => <option key={x}>{x}</option>)}</select>}>
            {list.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="exams-table"><thead><tr><th>Exam Name</th><th>Class</th><th>Type</th><th>Date</th><th>Status</th><th>Parents</th><th>Actions</th></tr></thead>
              <tbody>{list.map((e) => <tr key={e.id} className={exam && e.id === exam.id ? "picked" : ""} onClick={() => setPicked(e.id)} data-testid={`exam-row-${e.id}`}>
                <td><b>{e.name}</b></td><td>{e.class_name}</td><td>{e.exam_type}</td><td>{e.start_date ? shortDate(e.start_date) : "—"}</td><td><span className={`erp-badge ${STATUS_TONE[e.status]}`}>{e.status}</span></td>
                <td onClick={(ev) => ev.stopPropagation()}>{can("exam:manage") && e.status !== "Draft" ? <button className={`erp-btn ${e.published ? "ghost" : "green"} ex-pub`} onClick={() => publish(e)} data-testid={`exam-publish-${e.id}`}>{e.published ? "Published · Hide" : "Publish"}</button> : <span className={`erp-badge ${e.published ? "active" : "inactive"}`}>{e.published ? "Published" : "Not published"}</span>}</td>
                <td className="erp-actions" onClick={(ev) => ev.stopPropagation()}><button title="View results" onClick={() => setPicked(e.id)} data-testid={`exam-view-${e.id}`}><Eye size={16} /></button>
                  {can("exam:manage") && <><Link title="Edit" to={`/erp/exams/${e.id}/edit`} data-testid={`exam-edit-${e.id}`}><Pencil size={16} /></Link><button title="Delete" className="danger" onClick={() => remove(e)} data-testid={`exam-delete-${e.id}`}><Trash2 size={16} /></button></>}</td></tr>)}</tbody></table></div>
              : <Empty>No exams in {data.academic_year} yet.{can("exam:manage") ? " Press “Create New Exam” to add the first one." : ""}</Empty>}
            <p className="uc-count">Showing {list.length} of {data.exams.length} exams</p>
          </Card>
          {exam && results ? <ResultDetails key={exam.id} exam={exam} results={results} /> : <Card className="panel" title="Result Details" icon={BarChart3}><Empty>{exam ? "Loading…" : "Create an exam to see results here."}</Empty></Card>}
        </div>
        <div className="erp-grid three">
          <Card className="panel" title={`Performance Overview${exam ? ` · ${exam.class_name}` : ""}`} icon={BarChart3} testid="exam-performance-card">
            {chart.length ? <ResponsiveContainer width="100%" height={220}><BarChart data={chart} margin={{ top: 22, left: -22, right: 6 }}><XAxis dataKey="subject" tickLine={false} axisLine={false} interval={0} fontSize={11} /><YAxis domain={[0, 100]} tickLine={false} axisLine={false} />
              <Bar dataKey="percent" fill="#1583d8" radius={[6, 6, 0, 0]} maxBarSize={52}><LabelList dataKey="percent" position="top" formatter={(v) => `${v}%`} fontSize={12} fontWeight={700} /></Bar></BarChart></ResponsiveContainer> : <Empty>Subject averages appear after marks are entered.</Empty>}
          </Card>
          <Card className="panel" title="Top Performers" icon={Star} testid="exam-top-card">
            {results && results.top.length ? <ol className="ex-top">{results.top.map((t, i) => <li key={t.id}><i className={`r${i + 1}`}>{i + 1}</i><Link className="erp-link" to={`/erp/students/${t.id}`}>{t.name}</Link><b>{t.percent}%</b></li>)}</ol> : <Empty>No marks entered yet.</Empty>}
          </Card>
          <Card className="panel" title="Recent Activities" icon={History} testid="exam-activity-card">
            {data.activities.length ? <ul className="erp-feed">{data.activities.map((a) => <li key={a.id}><CheckCircle2 size={16} /><span>{a.text}</span><small>{timeAgo(a.created_at)}</small></li>)}</ul> : <Empty>Nothing yet.</Empty>}
          </Card>
        </div></>}
    </div>
  );
}

// ---------- Add / edit exam ----------
const duration = (a, b) => { if (!a || !b) return "—"; const [h1, m1] = a.split(":").map(Number); const [h2, m2] = b.split(":").map(Number); const mins = h2 * 60 + m2 - h1 * 60 - m1; return mins > 0 ? `${Math.floor(mins / 60)} Hours ${mins % 60} Minutes` : "—"; };

export function ExamForm() {
  const { id } = useParams();
  const api = useApi();
  const navigate = useNavigate();
  const { meta } = useOutletContext();
  const { data, error } = useLoad("/exams");
  const { data: existing } = useLoad(id ? `/exams/${id}` : "");
  const [form, setForm] = useState({ name: "", class_name: "Class 1", exam_type: "Mid Term", start_date: "", end_date: "", start_time: "09:00", end_time: "11:30", total_marks: 100, pass_marks: 35, grade_system: "A+ to F", instructions: "", status: "Scheduled", result_date: "" });
  const [subjects, setSubjects] = useState(null);  // [{ name, max_marks, on }]
  const [adding, setAdding] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!data || subjects || (id && !existing)) return;
    const chosen = existing ? existing.subjects : data.subjects.slice(0, 5).map((name) => ({ name, max_marks: 100 }));
    const extra = data.subjects.filter((n) => !chosen.some((c) => c.name === n)).map((name) => ({ name, max_marks: existing ? existing.total_marks : 100, on: false }));
    setSubjects([...chosen.map((c) => ({ ...c, on: true })), ...extra]);
    if (existing) setForm((f) => ({ ...f, ...Object.fromEntries(Object.keys(f).map((k) => [k, existing[k]])) }));
  }, [data, existing, id, subjects]);
  if (!data || !subjects) return <Loading error={error} />;
  const bind = (k) => ({ value: form[k], onChange: (e) => setForm({ ...form, [k]: e.target.value }), "data-testid": `exam-${k}-input` });
  const setSubject = (i, change) => setSubjects(subjects.map((s, n) => (n === i ? { ...s, ...change } : s)));
  const addSubject = () => { const name = adding.trim(); if (name.length < 2) return; if (subjects.some((s) => s.name.toLowerCase() === name.toLowerCase())) return toast.error("That subject is already in the list"); setSubjects([...subjects, { name, max_marks: Number(form.total_marks) || 100, on: true }]); setAdding(""); };
  const setAllMarks = () => setSubjects(subjects.map((s) => ({ ...s, max_marks: Number(form.total_marks) || 100 })));
  const save = async (status) => {
    const body = { ...form, status, total_marks: Number(form.total_marks), pass_marks: Number(form.pass_marks), subjects: subjects.filter((s) => s.on).map((s) => ({ name: s.name, max_marks: Number(s.max_marks) })) };
    if (!body.subjects.length) return toast.error("Choose at least one subject");
    setSaving(true);
    try { await api(id ? "put" : "post", id ? `/exams/${id}` : "/exams", body); toast.success(status === "Draft" ? "Exam saved as draft" : id ? "Exam updated" : "Exam created"); navigate("/erp/exams"); } catch (err) { toast.error(errorText(err)); } finally { setSaving(false); }
  };
  const chosen = subjects.filter((s) => s.on);
  return (
    <form onSubmit={(e) => { e.preventDefault(); save(form.status === "Draft" ? "Scheduled" : form.status); }} data-testid="erp-exam-form">
      <PageHead icon={Trophy} title={id ? "Edit Exam" : "Add New Exam"} text="Create and configure an examination"><Link className="erp-btn" to="/erp/exams" data-testid="exam-back-button"><ArrowLeft size={16} /> Back to Exams</Link></PageHead>
      <Card className="panel" title="Exam Details" icon={FileText}>
        <div className="erp-fields four">
          <Field label="Exam Name" required><input required minLength={2} {...bind("name")} placeholder="e.g. Mid Term Examination" /></Field>
          <Field label="Class" required><select {...bind("class_name")}><ClassOptions meta={meta} /></select></Field>
          <Field label="Exam Type"><select {...bind("exam_type")}>{data.types.map((t) => <option key={t}>{t}</option>)}</select></Field>
          <Field label="Academic Year"><input value={id && existing ? existing.academic_year : data.academic_year} disabled data-testid="exam-year-input" /></Field>
        </div>
      </Card>
      <div className="erp-grid two">
        <Card className="panel" title="Subjects" icon={BookOpen} testid="exam-subjects-card">
          <div className="ex-subjects">{subjects.map((s, i) => <label key={s.name}><input type="checkbox" checked={s.on} onChange={(e) => setSubject(i, { on: e.target.checked })} data-testid={`exam-subject-${s.name.toLowerCase().replace(/\s+/g, "-")}`} /> {s.name}</label>)}</div>
          <div className="erp-inline"><input value={adding} onChange={(e) => setAdding(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addSubject(); } }} placeholder="Another subject" maxLength={60} data-testid="exam-subject-new-input" />
            <button type="button" className="erp-btn ghost" onClick={addSubject} data-testid="exam-subject-add-button"><Plus size={15} /> Add Subject</button></div>
        </Card>
        <Card className="panel" title="Schedule & Dates" icon={CalendarDays}>
          <div className="erp-fields">
            <Field label="Start Date"><input type="date" {...bind("start_date")} /></Field><Field label="End Date"><input type="date" min={form.start_date} {...bind("end_date")} /></Field>
            <Field label="Exam Start Time"><input type="time" {...bind("start_time")} /></Field><Field label="Exam End Time"><input type="time" {...bind("end_time")} /></Field>
          </div>
          <p className="ex-duration" data-testid="exam-duration"><CalendarDays size={18} /> Exam Duration: <b>{duration(form.start_time, form.end_time)}</b></p>
        </Card>
      </div>
      <Card className="panel" title="Marks Configuration" icon={Star} action={<button type="button" className="erp-btn ghost" onClick={setAllMarks} data-testid="exam-set-marks-button"><Settings size={15} /> Set Marks</button>}>
        <div className="erp-grid two" style={{ marginBottom: 0 }}>
          <div className="erp-fields">
            <Field label="Total Marks (per subject)" required><input type="number" min={1} max={1000} required {...bind("total_marks")} /></Field>
            <Field label="Passing Marks (per subject)" required><input type="number" min={0} max={form.total_marks} required {...bind("pass_marks")} /></Field>
            <Field label="Grade System"><select {...bind("grade_system")}><option>A+ to F</option><option>Percentage only</option></select></Field>
            <p className="erp-note" style={{ gridColumn: "1 / -1" }}>“Set Marks” gives every subject the Total Marks. A student passes with {form.pass_marks} out of {form.total_marks} (or the same share) in every subject.</p>
          </div>
          <div><b className="uc-sub">Subject-wise Marks</b>
            <table className="erp-table compact" data-testid="exam-subject-marks"><thead><tr><th>Subject</th><th>Max Marks</th></tr></thead>
              <tbody>{chosen.map((s) => <tr key={s.name}><td>{s.name}</td><td><input type="number" min={1} max={1000} value={s.max_marks} onChange={(e) => setSubject(subjects.indexOf(s), { max_marks: e.target.value })} style={{ width: 90, height: 34 }} data-testid={`exam-max-${s.name.toLowerCase().replace(/\s+/g, "-")}`} /></td></tr>)}</tbody></table></div>
        </div>
      </Card>
      <Card className="panel" title="Additional Settings" icon={Settings}>
        <div className="erp-fields">
          <Field label="Exam Instructions" wide><textarea rows={3} maxLength={1000} {...bind("instructions")} placeholder="e.g. Use blue pen. No electronic devices allowed." /></Field>
          <Field label="Status"><select {...bind("status")}><option>Scheduled</option><option>Ongoing</option><option>Completed</option>{form.status === "Draft" && <option>Draft</option>}</select></Field>
          <Field label="Result Declaration Date"><input type="date" {...bind("result_date")} /></Field>
        </div>
        <div className="erp-formactions"><button type="button" className="erp-btn ghost" disabled={saving} onClick={() => save("Draft")} data-testid="exam-draft-button"><Save size={16} /> Save as Draft</button>
          <button className="erp-btn" disabled={saving} data-testid="exam-save-button"><Check size={16} /> {id ? "Update Exam" : "Create Exam"}</button></div>
      </Card>
    </form>
  );
}

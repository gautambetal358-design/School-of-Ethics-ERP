import { useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { CalendarDays, Pencil, Plus, Printer, Save, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { errorText, shortDate, useApi, useLoad } from "@/erp/api";
import { Card, Empty, Field, Loading, PageHead, ClassOptions } from "@/erp/ui";

const blank = { id: "", exam_id: "", class_name: "", date: "", subject: "", start_time: "09:00", end_time: "10:00", classroom: "", assigned_teacher: "", status: "Scheduled" };
const dayName = (date) => date ? new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "long", timeZone: "UTC" }) : "—";

export default function ExamTimetable() {
  const api = useApi();
  const { meta, can } = useOutletContext();
  const exams = useLoad("/exams");
  const schedule = useLoad("/exam-timetable");
  const [classFilter, setClassFilter] = useState("");
  const [examFilter, setExamFilter] = useState("");
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const editable = can("exam:manage");

  const examRows = exams.data?.exams || [];
  const rows = useMemo(() => (schedule.data?.items || []).filter((item) =>
    (!classFilter || item.class_name === classFilter) && (!examFilter || item.exam_id === examFilter)
  ).sort((a, b) => a.date.localeCompare(b.date) || a.start_time.localeCompare(b.start_time)), [schedule.data, classFilter, examFilter]);

  const chooseExam = (examId) => {
    const exam = examRows.find((item) => item.id === examId);
    setForm({ ...blank, exam_id: examId, class_name: exam?.class_name || classFilter || "" });
  };
  const save = async (event) => {
    event.preventDefault();
    if (!form || form.end_time <= form.start_time) return toast.error("End time must be after start time");
    setSaving(true);
    const body = { ...form };
    delete body.id;
    try {
      await api(form.id ? "put" : "post", form.id ? `/exam-timetable/${form.id}` : "/exam-timetable", body);
      toast.success(form.id ? "Timetable updated" : "Timetable entry added");
      setForm(null);
      schedule.reload();
    } catch (err) { toast.error(errorText(err)); } finally { setSaving(false); }
  };
  const remove = async (item) => {
    if (!window.confirm(`Remove ${item.subject} on ${shortDate(item.date)} from the timetable?`)) return;
    try { await api("delete", `/exam-timetable/${item.id}`); toast.success("Timetable entry removed"); schedule.reload(); }
    catch (err) { toast.error(errorText(err)); }
  };
  const edit = (item) => setForm({ ...blank, ...item });

  if (!exams.data || !schedule.data) return <Loading error={exams.error || schedule.error} />;

  return (
    <div className="et-wrap" data-testid="erp-exam-timetable">
      <PageHead icon={CalendarDays} title="Exam Timetable" text="View and manage examination schedules">
        <button className="erp-btn ghost" onClick={() => window.print()} data-testid="exam-timetable-print"><Printer size={16} /> Print / Save PDF</button>
        {editable && <button className="erp-btn" onClick={() => setForm({ ...blank, class_name: classFilter || "" })} data-testid="exam-timetable-add"><Plus size={16} /> Add Schedule</button>}
      </PageHead>

      <Card className="panel" title="Filters" icon={CalendarDays}>
        <div className="erp-fields three">
          <Field label="Class"><select value={classFilter} onChange={(e) => setClassFilter(e.target.value)} data-testid="timetable-class-filter"><option value="">All classes</option><ClassOptions meta={meta} /></select></Field>
          <Field label="Exam"><select value={examFilter} onChange={(e) => setExamFilter(e.target.value)} data-testid="timetable-exam-filter"><option value="">All exams</option>{examRows.filter((x) => !classFilter || x.class_name === classFilter).map((x) => <option key={x.id} value={x.id}>{x.name} · {x.class_name}</option>)}</select></Field>
          <Field label="Academic Year"><input value={schedule.data.academic_year || meta.academic_year} disabled /></Field>
        </div>
      </Card>

      {form && <form onSubmit={save} className="erp-card panel" data-testid="exam-timetable-form">
        <header><h2>{form.id ? "Edit Timetable Entry" : "Add Timetable Entry"}</h2></header>
        <div className="erp-fields four">
          <Field label="Exam" required><select required value={form.exam_id} onChange={(e) => chooseExam(e.target.value)}><option value="">Select exam</option>{examRows.map((x) => <option key={x.id} value={x.id}>{x.name} · {x.class_name}</option>)}</select></Field>
          <Field label="Class"><input value={form.class_name} readOnly /></Field>
          <Field label="Exam Date" required><input type="date" required value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></Field>
          <Field label="Subject" required><input required minLength={2} maxLength={60} value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} placeholder="e.g. Mathematics" /></Field>
          <Field label="Start Time" required><input type="time" required value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })} /></Field>
          <Field label="End Time" required><input type="time" required value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })} /></Field>
          <Field label="Classroom"><input maxLength={80} value={form.classroom} onChange={(e) => setForm({ ...form, classroom: e.target.value })} placeholder="Room 101" /></Field>
          <Field label="Assigned Teacher"><input maxLength={100} value={form.assigned_teacher} onChange={(e) => setForm({ ...form, assigned_teacher: e.target.value })} placeholder="Teacher name" /></Field>
        </div>
        <div className="erp-formactions"><button type="button" className="erp-btn ghost" onClick={() => setForm(null)}>Cancel</button><button className="erp-btn" disabled={saving}><Save size={16} /> {saving ? "Saving…" : "Save Schedule"}</button></div>
      </form>}

      <Card className="flush panel" title={`Exam Timetable${classFilter ? ` · ${classFilter}` : ""}`} icon={CalendarDays} testid="exam-timetable-card">
        {rows.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="exam-timetable-table"><thead><tr><th>Date</th><th>Day</th><th>Exam</th><th>Class</th><th>Subject</th><th>Exam Time</th><th>Classroom</th><th>Assigned Teacher</th><th>Status</th>{editable && <th>Actions</th>}</tr></thead>
          <tbody>{rows.map((item) => <tr key={item.id}><td>{shortDate(item.date)}</td><td>{dayName(item.date)}</td><td>{item.exam_name}</td><td>{item.class_name}</td><td><b>{item.subject}</b></td><td>{item.start_time} – {item.end_time}</td><td>{item.classroom || "—"}</td><td>{item.assigned_teacher || "—"}</td><td><span className={`erp-badge ${item.status === "Scheduled" ? "active" : item.status === "Upcoming" ? "on-hold" : "inactive"}`}>{item.status}</span></td>{editable && <td><span className="erp-inline" style={{ margin: 0 }}><button type="button" className="erp-icon" aria-label="Edit timetable entry" onClick={() => edit(item)}><Pencil size={15} /></button><button type="button" className="erp-icon danger" aria-label="Remove timetable entry" onClick={() => remove(item)}><Trash2 size={15} /></button></span></td>}</tr>)}</tbody></table></div> : <Empty>No timetable entries match these filters. Add an exam schedule to get started.</Empty>}
      </Card>
      <p className="erp-note">Use Print / Save PDF to print this timetable or save it as a PDF from your browser.</p>
    </div>
  );
}

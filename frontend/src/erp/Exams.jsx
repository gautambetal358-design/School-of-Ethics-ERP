import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { ClipboardList, Save } from "lucide-react";
import { toast } from "sonner";
import { errorText, useApi, useLoad, classOptions, sectionOptions, firstClass } from "@/erp/api";
import { Card, Empty, Field, Loading, PageHead, ClassOptions } from "@/erp/ui";

export default function Exams() {
  const { meta } = useOutletContext();
  const api = useApi();
  const { data: options } = useLoad("/marks/options");
  const [pick, setPick] = useState({ ...firstClass(meta), exam: "", subject: "" });
  const ready = pick.class_name && pick.exam.trim().length > 1 && pick.subject.trim().length > 1;
  const { data, error, reload } = useLoad(ready ? `/marks?${new URLSearchParams(pick)}` : "");
  const [maxMarks, setMaxMarks] = useState(100);
  const [marks, setMarks] = useState({});
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!data) return;
    setMarks(Object.fromEntries(data.students.map((s) => [s.id, s.marks ?? ""])));
    if (data.max_marks) setMaxMarks(data.max_marks);
  }, [data]);
  const set = (key) => (e) => setPick(key === "class_name" ? { ...pick, class_name: e.target.value, section: sectionOptions(meta, e.target.value)[0] } : { ...pick, [key]: e.target.value });
  const save = async () => {
    setSaving(true);
    try {
      const entries = Object.entries(marks).filter(([, v]) => v !== "").map(([student_id, v]) => ({ student_id, marks: Number(v) }));
      const r = await api("put", "/marks", { ...pick, max_marks: Number(maxMarks), entries });
      toast.success(`Marks saved for ${r.saved} students`); reload();
    } catch (err) { toast.error(errorText(err)); } finally { setSaving(false); }
  };
  return (
    <div data-testid="erp-exams">
      <PageHead icon={ClipboardList} title="Examinations" text="Enter exam marks for a class; results appear on each student's profile" />
      <Card>
        <div className="erp-fields five">
          <Field label="Class"><select value={pick.class_name} onChange={set("class_name")} data-testid="exam-class-select"><ClassOptions meta={meta} only={classOptions(meta)} /></select></Field>
          <Field label="Section"><select value={pick.section} onChange={set("section")} data-testid="exam-section-select">{sectionOptions(meta, pick.class_name).map((s) => <option key={s}>{s}</option>)}</select></Field>
          <Field label="Exam" required><input list="exam-names" value={pick.exam} onChange={set("exam")} placeholder="e.g. Unit Test 1" data-testid="exam-name-input" /></Field>
          <Field label="Subject" required><input list="subject-names" value={pick.subject} onChange={set("subject")} placeholder="e.g. Mathematics" data-testid="exam-subject-input" /></Field>
          <Field label="Maximum Marks" required><input type="number" min="1" value={maxMarks} onChange={(e) => setMaxMarks(e.target.value)} data-testid="exam-max-input" /></Field>
        </div>
        <datalist id="exam-names">{options?.exams.map((e) => <option key={e} value={e} />)}</datalist>
        <datalist id="subject-names">{options?.subjects.map((s) => <option key={s} value={s} />)}</datalist>
      </Card>
      {!ready ? <Empty>Type the exam name and subject to load the class list.</Empty> : !data ? <Loading error={error} /> : (
        <Card className="flush" title={`${pick.exam} · ${pick.subject} · ${pick.class_name} - ${pick.section}`} testid="exam-marks-card">
          {data.students.length ? <>
            <div className="erp-table-wrap"><table className="erp-table inputs"><thead><tr><th>Roll No.</th><th>Student</th><th>Marks (out of {maxMarks})</th></tr></thead>
              <tbody>{data.students.map((s) => <tr key={s.id}><td>{s.roll_no || "—"}</td><td>{s.name}</td>
                <td><input type="number" min="0" max={maxMarks} value={marks[s.id] ?? ""} onChange={(e) => setMarks({ ...marks, [s.id]: e.target.value })} data-testid={`exam-marks-${s.roll_no}`} /></td></tr>)}</tbody></table></div>
            <div className="erp-formactions pad"><button className="erp-btn" disabled={saving} onClick={save} data-testid="exam-save-button"><Save size={15} /> {saving ? "Saving…" : "Save Marks"}</button></div>
          </> : <Empty>No active students in this class and section.</Empty>}
        </Card>
      )}
    </div>
  );
}

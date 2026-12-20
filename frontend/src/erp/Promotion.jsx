import { useEffect, useState } from "react";
import { Link, useOutletContext } from "react-router-dom";
import { ArrowUpCircle, History, Search } from "lucide-react";
import { toast } from "sonner";
import { errorText, nextClass, useApi, useLoad } from "@/erp/api";
import { Badge, Card, Empty, Loading, PageHead, ClassOptions } from "@/erp/ui";

// ---------- Results and promotion to the next academic year (administrator) ----------
export function Promotion() {
  const api = useApi();
  const { meta } = useOutletContext();
  const [pick, setPick] = useState({ class_name: "Class 1", section: "" });
  const { data, error, reload } = useLoad(`/promotion?${new URLSearchParams(pick)}`);
  const [draft, setDraft] = useState({});
  const [chosen, setChosen] = useState([]);
  const [stream, setStream] = useState("");
  useEffect(() => { if (data) { setDraft(Object.fromEntries(data.students.map((s) => [s.id, s.result]))); setChosen([]); } }, [data]);
  if (!data) return <Loading error={error} />;
  const pending = data.students.filter((s) => !s.published);
  const ready = data.students.filter((s) => s.published);
  const saveResults = async (publish) => {
    const entries = pending.filter((s) => draft[s.id]).map((s) => ({ student_id: s.id, result: draft[s.id] }));
    if (!entries.length) return toast.error("Choose Pass or Fail for at least one student");
    if (publish && !window.confirm(`Publish the final result of ${entries.length} students for ${data.academic_year}? Parents can then see it and the students appear in the promotion list.`)) return;
    try { await api("put", "/results", { entries, publish }); toast.success(publish ? "Result published" : "Result saved as draft"); reload(); } catch (err) { toast.error(errorText(err)); }
  };
  const promote = async () => {
    if (pick.class_name === "Class 10" && !stream && ready.some((s) => chosen.includes(s.id) && s.result === "Pass")) return toast.error("Choose Arts, Commerce or Science for the chosen students first");
    if (!window.confirm(`Move ${chosen.length} students to ${data.next_year}? Passed students go to the next class, failed students repeat the same class. Their ${data.academic_year} record is kept.`)) return;
    try {
      const r = await api("post", "/promotion", { student_ids: chosen, stream });
      toast.success(`${r.promoted} promoted, ${r.repeated} repeating, ${r.passed_out} passed out${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}`);
      reload();
    } catch (err) { toast.error(errorText(err)); }
  };
  const unpublish = async (s) => { try { await api("put", "/results", { entries: [{ student_id: s.id, result: s.result }], publish: false }); reload(); } catch (err) { toast.error(errorText(err)); } };
  const toggle = (id) => setChosen(chosen.includes(id) ? chosen.filter((x) => x !== id) : [...chosen, id]);
  return (
    <div data-testid="erp-promotion">
      <PageHead icon={ArrowUpCircle} title="Results & Promotion" text={`Decide the final result for ${data.academic_year}, publish it, then promote to ${data.next_year}`} />
      <div className="erp-filters">
        <select value={pick.class_name} onChange={(e) => setPick({ ...pick, class_name: e.target.value })} data-testid="promotion-class-filter"><ClassOptions meta={meta} /></select>
        <select value={pick.section} onChange={(e) => setPick({ ...pick, section: e.target.value })} data-testid="promotion-section-filter"><option value="">All Sections</option>{meta.sections.map((c) => <option key={c}>{c}</option>)}</select>
      </div>
      <Card className="flush" title={`Step 1 · Final result (${pending.length} students not published)`} testid="results-card"
        action={pending.length > 0 && <div className="erp-inline"><button className="erp-btn ghost" onClick={() => setDraft({ ...draft, ...Object.fromEntries(pending.map((s) => [s.id, "Pass"])) })} data-testid="results-all-pass">Mark all Pass</button>
          <button className="erp-btn ghost" onClick={() => saveResults(false)} data-testid="results-save-draft">Save draft</button><button className="erp-btn" onClick={() => saveResults(true)} data-testid="results-publish">Publish Result</button></div>}>
        {pending.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="results-table"><thead><tr><th>Roll No.</th><th>Student</th><th>Class</th><th>Marks %</th><th>Result</th></tr></thead>
          <tbody>{pending.map((s) => <tr key={s.id}><td>{s.roll_no || "—"}</td><td><Link className="erp-link" to={`/erp/students/${s.id}`}>{s.name}</Link><small style={{ display: "block" }}>{s.admission_no}</small></td><td>{s.class_name} - {s.section}</td><td>{s.percent == null ? "No marks" : `${s.percent}%`}</td>
            <td><select value={draft[s.id] || ""} onChange={(e) => setDraft({ ...draft, [s.id]: e.target.value })} data-testid={`result-select-${s.admission_no}`}><option value="">Not decided</option><option>Pass</option><option>Fail</option></select></td></tr>)}</tbody></table></div>
          : <Empty>Every student of this class in {data.academic_year} has a published result, or has already moved to the next year.</Empty>}
      </Card>
      <Card className="flush" title={`Step 2 · Promote to ${data.next_year} (${ready.length} with published result)`} testid="promotion-card"
        action={ready.length > 0 && <div className="erp-inline">{pick.class_name === "Class 10" && <select value={stream} onChange={(e) => setStream(e.target.value)} data-testid="promotion-stream-select"><option value="">Class 11 stream…</option>{meta.streams.map((s) => <option key={s} value={s}>Class 11 {s}</option>)}</select>}
          <button className="erp-btn ghost" onClick={() => setChosen(chosen.length === ready.length ? [] : ready.map((s) => s.id))} data-testid="promotion-select-all">{chosen.length === ready.length ? "Clear" : "Select all"}</button>
          <button className="erp-btn green" disabled={!chosen.length} onClick={promote} data-testid="promotion-promote-button"><ArrowUpCircle size={16} /> Promote to Next Year ({chosen.length})</button></div>}>
        {ready.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="promotion-table"><thead><tr><th /><th>Student</th><th>Now</th><th>Result</th><th>In {data.next_year}</th><th /></tr></thead>
          <tbody>{ready.map((s) => { const next = nextClass(s.class_name, stream, meta.classes); return (
            <tr key={s.id} data-testid={`promotion-row-${s.admission_no}`}><td><input type="checkbox" checked={chosen.includes(s.id)} onChange={() => toggle(s.id)} data-testid={`promotion-check-${s.admission_no}`} /></td>
              <td><Link className="erp-link" to={`/erp/students/${s.id}`}>{s.name}</Link><small style={{ display: "block" }}>{s.admission_no}</small></td><td>{s.class_name} - {s.section}</td><td><Badge>{s.result}</Badge></td>
              <td>{s.result === "Pass" ? (next === "" ? "Passed out of school" : next === null ? "Choose the Class 11 stream above" : `${next} - ${s.section}`) : `Repeats ${s.class_name} - ${s.section}`}</td>
              <td><button className="erp-link" onClick={() => unpublish(s)} data-testid={`result-unpublish-${s.admission_no}`}>Change result</button></td></tr>); })}</tbody></table></div>
          : <Empty>The promotion list appears here after the result is published in Step 1.</Empty>}
      </Card>
    </div>
  );
}

// ---------- Students page: search every academic year ----------
export function AllYearsSearch() {
  const [typed, setTyped] = useState("");
  const [q, setQ] = useState("");
  const { data, error } = useLoad(q ? `/students-history?q=${encodeURIComponent(q)}` : "");
  return (
    <Card title="Search All Years" icon={History} testid="all-years-card">
      <form className="erp-filters" style={{ margin: 0 }} onSubmit={(e) => { e.preventDefault(); if (typed.trim().length < 2) return toast.error("Type at least 2 letters"); setQ(typed.trim()); }}>
        <div className="erp-search"><Search size={18} /><input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Student name or admission number — shows every year enrolled" data-testid="all-years-input" /></div>
        <button className="erp-btn" data-testid="all-years-button">Search all years</button>
      </form>
      {q && (!data ? <Loading error={error} /> : data.length ? <div className="erp-table-wrap"><table className="erp-table" data-testid="all-years-table"><thead><tr><th>Student</th><th>Academic Year</th><th>Class &amp; Section</th><th>Roll No.</th><th>Result</th></tr></thead>
        <tbody>{data.flatMap((s) => s.years.map((y, i) => <tr key={s.id + y.academic_year}><td>{i === 0 && <><Link className="erp-link" to={`/erp/students/${s.id}`}>{s.name}</Link><small style={{ display: "block" }}>{s.admission_no}</small></>}</td>
          <td>{y.academic_year}{y.current ? " (latest)" : ""}</td><td>{y.class_name} - {y.section}</td><td>{y.roll_no || "—"}</td><td>{y.result || "—"}</td></tr>))}</tbody></table></div>
        : <Empty>No student matches “{q}” in any year.</Empty>)}
    </Card>
  );
}

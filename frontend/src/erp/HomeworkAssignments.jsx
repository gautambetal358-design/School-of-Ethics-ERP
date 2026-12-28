import { useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import {
  BookOpen, ClipboardList, FileQuestion, GraduationCap, LibraryBig, ListChecks, Plus,
  Search, Send, FileText, Pencil, Trash2, Printer, Download, CircleCheck, Clock3,
  Users, BarChart3, Upload, Sparkles, Check, X, Eye, FileUp, BookMarked, ShieldCheck
} from "lucide-react";
import { LOGO } from "@/erp/ui";
import { useApi, errorText } from "@/erp/api";
import "./HomeworkAssignments.css";

const KEY = "soe_homework_assignment_workspace_v1";
const INITIAL = {
  books: [], lessons: [], questions: [], work: [],
  papers: []
};
const readStore = () => { try { const saved = JSON.parse(localStorage.getItem(KEY)); if (!saved) return INITIAL; return { ...INITIAL, ...saved, books: (saved.books || []).filter((x) => x.id !== "book-demo"), lessons: (saved.lessons || []).filter((x) => !/^l[1-6]$/.test(x.id)), questions: (saved.questions || []).filter((x) => !/^q[1-4]$/.test(x.id)), work: (saved.work || []).filter((x) => !/^w[1-2]$/.test(x.id)), papers: [] }; } catch { return INITIAL; } };
const VIEWS = [
  ["Overview", GraduationCap], ["Textbook Library", LibraryBig], ["Lesson Plans", BookMarked], ["Topic & Lesson Bank", BookOpen],
  ["Question Bank", FileQuestion], ["Create Homework", ClipboardList], ["Create Assignment", ListChecks],
  ["Question Paper", FileText], ["Answer Key", ShieldCheck], ["Reports & Approvals", BarChart3],
];
const TYPES = ["MCQ", "Very Short Answer", "Short Answer", "Long Answer", "Detailed Answer"];
const moneyDate = (value) => value ? new Date(value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "—";
const uid = () => window.crypto?.randomUUID?.() || String(Date.now()) + Math.random().toString(16).slice(2);

function Button({ children, onClick, tone = "primary", type = "button", disabled, ...props }) {
  return <button type={type} className={"hw-btn " + tone} onClick={onClick} disabled={disabled} {...props}>{children}</button>;
}
function SectionHead({ icon: Icon, title, note, action }) {
  return <div className="hw-section-head"><div className="hw-section-icon"><Icon size={20} /></div><div><h2>{title}</h2>{note && <p>{note}</p>}</div>{action && <div className="hw-section-action">{action}</div>}</div>;
}
function Stat({ icon: Icon, label, value, color }) {
  return <div className={"hw-stat " + color}><span className="hw-stat-icon"><Icon size={23} /></span><span><small>{label}</small><b>{value}</b></span></div>;
}

export default function HomeworkAssignments() {
  const { meta, me } = useOutletContext();
  const api = useApi();
  const canApprove = ["admin", "principal"].includes(me?.role);
  const [store, setStore] = useState(readStore);
  const [view, setView] = useState("Overview");
  const [search, setSearch] = useState("");
  const [subject, setSubject] = useState("Mathematics");
  const [selectedLessons, setSelectedLessons] = useState([]);
  const [textbooks, setTextbooks] = useState([]);
  const [lessonPlans, setLessonPlans] = useState([]);
  const [papers, setPapers] = useState([]);
  const [homeworkItems, setHomeworkItems] = useState([]);
  const [activePlan, setActivePlan] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [upload, setUpload] = useState({ board: "Maharashtra State Board", className: "Class 5", medium: "English", subject: "Mathematics" });
  const [file, setFile] = useState(null);
  const [plan, setPlan] = useState({ kind: "Homework", title: "", className: "Class 5", subject: "Mathematics", type: "MCQ", count: 10, marks: 20, difficulty: "Medium", submission: "Notebook", due: "", audience: "Entire Class" });
  const [paper, setPaper] = useState({ exam: "Mid Term", className: "Class 5", subject: "Mathematics", duration: 120, instructions: "All questions are compulsory. Show your working.", pattern: { "MCQ": { count: 10, marks: 1 }, "Very Short Answer": { count: 5, marks: 2 }, "Short Answer": { count: 4, marks: 3 }, "Long Answer": { count: 2, marks: 5 }, "Detailed Answer": { count: 1, marks: 8 } } });
  const [activePaper, setActivePaper] = useState(null);
  const [newQuestion, setNewQuestion] = useState("");
  const [newLesson, setNewLesson] = useState("");
  const classes = useMemo(() => (meta?.class_groups || []).flatMap((g) => g.classes || []), [meta]);
  const classFallback = classes.length ? classes : ["Class 1", "Class 2", "Class 3", "Class 4", "Class 5", "Class 6", "Class 7", "Class 8", "Class 9", "Class 10"];
  const totalMarks = Object.values(paper.pattern).reduce((sum, row) => sum + Number(row.count || 0) * Number(row.marks || 0), 0);
  const dueWork = homeworkItems.filter((x) => x.status === "Published").length;
  const pending = papers.filter((x) => x.status === "Pending Approval").length;
  const shownPaper = activePaper || papers[0] || null;

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(store)); }, [store]);
  const setWork = (change) => setStore((old) => ({ ...old, work: change(old.work) }));
  const toggleLesson = (id) => setSelectedLessons((old) => old.includes(id) ? old.filter((x) => x !== id) : [...old, id]);
  const go = (name) => setView(name);
  useEffect(() => {
    let alive = true;
    Promise.all([
      api("get", "/learning/textbooks"),
      api("get", "/learning/lesson-plans"),
      api("get", "/learning/question-papers"),
      api("get", "/learning/homework"),
    ]).then(([booksData, plansData, papersData, homeworkData]) => {
      if (!alive) return;
      setTextbooks(booksData.items || []);
      setLessonPlans(plansData.items || []);
      setPapers(papersData.items || []);
      setHomeworkItems(homeworkData.items || []);
    }).catch((err) => {
      if (alive) toast.error(errorText(err));
    });
    return () => { alive = false; };
  }, [api]);

  const uploadBook = async (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    if (!file) return toast.error("Choose a PDF textbook first.");
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return toast.error("Upload a PDF textbook.");
    const form = new FormData();
    form.append("academic_year", meta?.academic_year || "2026-2027");
    form.append("board", upload.board);
    form.append("class_name", upload.className);
    form.append("medium", upload.medium);
    form.append("subject", upload.subject);
    form.append("file", file);
    setAiBusy(true);
    try {
      const book = await api("post", "/learning/textbooks", form, { skipOfflineQueue: true, requireNetwork: true });
      setTextbooks((old) => [book, ...old]);
      setSubject(book.subject);
      setFile(null);
      formElement.reset();
      toast.success("Textbook saved. Now generate its AI lesson plan.");
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setAiBusy(false);
    }
  };

  const generateLessonPlan = async (book) => {
    setAiBusy(true);
    try {
      const result = await api("post", "/learning/lesson-plans/generate", { textbook_id: book.id }, { skipOfflineQueue: true, requireNetwork: true });
      setLessonPlans((old) => [result, ...old]);
      setActivePlan(result);
      setSelectedLessons([]);
      setSubject(result.subject);
      setUpload((old) => ({ ...old, className: result.class_name }));
      setPaper((old) => ({ ...old, className: result.class_name, subject: result.subject }));
      setView("Lesson Plans");
      toast.success("AI lesson plan is ready. Review it and select the lessons.");
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setAiBusy(false);
    }
  };

  const saveLessonPlan = async () => {
    if (!activePlan) return;
    setAiBusy(true);
    try {
      const saved = await api("patch", `/learning/lesson-plans/${activePlan.id}`, {
        title: activePlan.title, summary: activePlan.summary, lessons: activePlan.lessons,
      }, { skipOfflineQueue: true, requireNetwork: true });
      setActivePlan(saved);
      setLessonPlans((old) => old.map((x) => x.id === saved.id ? saved : x));
      toast.success("Reviewed lesson plan saved.");
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setAiBusy(false);
    }
  };

  const saveQuestionEdits = async () => {
    if (!activePaper) return;
    setAiBusy(true);
    try {
      const saved = await api("patch", `/learning/question-papers/${activePaper.id}`, { questions: activePaper.questions }, { skipOfflineQueue: true, requireNetwork: true });
      setActivePaper(saved);
      setPapers((old) => old.map((x) => x.id === saved.id ? saved : x));
      toast.success("Question edits saved. The paper remains pending approval.");
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setAiBusy(false);
    }
  };

  const makePaper = async () => {
    if (!activePlan) return toast.error("Select an AI lesson plan first.");
    if (!selectedLessons.length) return toast.error("Select lessons from the chosen plan.");
    setAiBusy(true);
    try {
      const generated = await api("post", "/learning/question-papers/generate", {
        lesson_plan_id: activePlan.id, lesson_ids: selectedLessons,
        exam_name: paper.exam + " Examination", class_name: paper.className, subject: paper.subject,
        duration_minutes: Number(paper.duration), instructions: paper.instructions, pattern: paper.pattern,
      }, { skipOfflineQueue: true, requireNetwork: true });
      setPapers((old) => [generated, ...old]);
      setActivePaper(generated);
      setView("Question Paper");
      toast.success("AI question paper and answer key generated. Review before Principal approval.");
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setAiBusy(false);
    }
  };

  const decidePaper = async (id) => {
    try {
      const approved = await api("post", `/learning/question-papers/${id}/approve`, {}, { skipOfflineQueue: true, requireNetwork: true });
      setPapers((old) => old.map((x) => x.id === id ? approved : x));
      setActivePaper(approved);
      toast.success(`Approved as version ${approved.version}.`);
    } catch (err) {
      toast.error(errorText(err));
    }
  };
  const saveWork = async (event, status = "Draft") => {
    event?.preventDefault();
    const title = plan.title.trim() || (selectedLessons.map((id) => activePlan?.lessons.find((l) => l.id === id)?.title).filter(Boolean).join(" & ") || plan.subject) + " Practice";
    if (status === "Published" && !plan.due) return toast.error("Choose a submission date and time before publishing.");
    if (!selectedLessons.length) return toast.error("Select at least one lesson.");
    if (!activePlan) return toast.error("Choose a reviewed AI lesson plan first.");
    if (plan.audience === "Selected Students") return toast.error("Choose a whole class or section; individual student selection is not set up yet.");
    const section = plan.audience === "Entire Class" ? "" : plan.audience.replace("Section ", "");
    try {
      const saved = await api("post", "/learning/homework", {
        title, kind: plan.kind, class_name: plan.className, section, subject: plan.subject,
        question_type: plan.type, question_count: Number(plan.count), total_marks: Number(plan.marks),
        difficulty: plan.difficulty, submission_type: plan.submission, due_at: new Date(plan.due).toISOString(),
        lesson_plan_id: activePlan.id, lesson_ids: selectedLessons, status,
      }, { skipOfflineQueue: true, requireNetwork: true });
      setHomeworkItems((old) => [saved, ...old.filter((x) => x.id !== saved.id)]);
      setPlan((old) => ({ ...old, title: "" }));
      toast.success(status === "Published" ? "Published to the Student/Parent app. Linked accounts were notified." : "Draft saved to the ERP server.");
      setView("Reports & Approvals");
    } catch (err) { toast.error(errorText(err)); }
  };
  const deleteWork = (id) => setWork((old) => old.filter((x) => x.id !== id));
  const filteredLessons = store.lessons.filter((x) => x.subject === subject && (!search || x.title.toLowerCase().includes(search.toLowerCase())));
  const filteredQuestions = store.questions.filter((q) => {
    const lesson = store.lessons.find((x) => x.id === q.lessonId);
    return (!search || (q.text + " " + (lesson?.title || "")).toLowerCase().includes(search.toLowerCase()));
  });

  return (
    <div className="hw-module" data-testid="homework-module">
      <header className="hw-hero">
        <div className="hw-hero-mark"><BookOpen size={28} /></div>
        <div><p className="hw-eyebrow">School of Ethics · Academic Management</p><h1>Homework &amp; Assignment</h1><p>Textbooks, lessons, practice work and examination papers in one place</p></div>
        <span className="hw-year">Academic Year <b>{meta?.academic_year || "2026–2027"}</b></span>
      </header>

      <div className="hw-stats">
        <Stat icon={LibraryBig} label="Textbooks" value={textbooks.length} color="blue" />
        <Stat icon={ClipboardList} label="Published Work" value={dueWork} color="green" />
        <Stat icon={FileQuestion} label="Question Bank" value={store.questions.length} color="orange" />
        <Stat icon={Clock3} label="Papers Awaiting Approval" value={pending} color="purple" />
      </div>

      <nav className="hw-tabs" aria-label="Homework and assignment screens">
        {VIEWS.map(([name, Icon]) => <button key={name} type="button" className={view === name ? "active" : ""} onClick={() => go(name)} data-testid={"homework-tab-" + name.toLowerCase().replaceAll(" ", "-")}><Icon size={16} />{name}</button>)}
      </nav>

      {view === "Overview" && <div className="hw-overview">
        <div className="hw-tiles">
          {VIEWS.slice(1).map(([name, Icon], i) => <button type="button" key={name} className={"hw-tile tone-" + (i % 6)} onClick={() => go(name)}><span><Icon size={25} /></span><b>{name}</b><small>{["Upload and browse subject textbooks", "Choose chapters and page ranges", "Create and review practice questions", "Prepare work for a class", "Create work with multiple lesson groups", "Build a complete exam paper", "Review answer keys", "Track approvals and class activity"][i]}</small></button>)}
        </div>
        <section className="hw-panel">
          <SectionHead icon={Clock3} title="Recent Work" note="Draft and published homework, assignments and papers" action={<Button tone="outline" onClick={() => go("Reports & Approvals")}>View all</Button>} />
          <div className="hw-table-wrap"><table className="hw-table"><thead><tr><th>Title</th><th>Type</th><th>Class · Subject</th><th>Due date</th><th>Status</th><th></th></tr></thead><tbody>
            {store.work.slice(0, 5).map((item) => <tr key={item.id}><td><b>{item.title}</b></td><td>{item.kind}</td><td>{item.className} · {item.subject}</td><td>{moneyDate(item.due)}</td><td><span className={"hw-status " + item.status.toLowerCase().replace(" ", "-")}>{item.status}</span></td><td><button className="hw-icon-btn" title="Delete local item" onClick={() => deleteWork(item.id)}><Trash2 size={15} /></button></td></tr>)}
            {store.work.length === 0 && <tr><td colSpan="6" className="hw-empty">No work saved yet.</td></tr>}
          </tbody></table></div>
        </section>
        <section className="hw-panel"><SectionHead icon={ShieldCheck} title="Approval Queue" note="Official question papers need principal approval before use" />
          {papers.filter((x) => x.status === "Pending Approval").length ? papers.filter((x) => x.status === "Pending Approval").map((x) => <div className="hw-approval-row" key={x.id}><span><b>{x.title}</b><small>{x.class_name} · {x.subject} · {x.marks} marks</small></span><Button tone="outline" onClick={() => { setActivePaper(x); go("Question Paper"); }}>Review</Button></div>) : <p className="hw-muted">No papers waiting for approval.</p>}
        </section>
      </div>}

      {view === "Textbook Library" && <section className="hw-panel">
        <SectionHead icon={FileUp} title="Upload Subject Textbook" note="Upload a textbook first. Then generate an AI lesson plan from its PDF." />
        <form className="hw-form" onSubmit={uploadBook}>
          <label>Academic year<input value={meta?.academic_year || "2026-2027"} disabled /></label>
          <label>Board<select value={upload.board} onChange={(e) => setUpload({ ...upload, board: e.target.value })}><option>Maharashtra State Board</option><option>CBSE</option><option>Other</option></select></label>
          <label>Class<select value={upload.className} onChange={(e) => setUpload({ ...upload, className: e.target.value })}>{classFallback.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Medium<select value={upload.medium} onChange={(e) => setUpload({ ...upload, medium: e.target.value })}><option>English</option><option>Marathi</option><option>Hindi</option></select></label>
          <label>Subject<select value={upload.subject} onChange={(e) => setUpload({ ...upload, subject: e.target.value })}>{["Mathematics", "English", "Marathi", "Hindi", "Science", "Social Studies", "EVS"].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="hw-file"><span><Upload size={22} /><b>{file ? file.name : "Choose a PDF textbook"}</b><small>PDF · saved securely · maximum 25 MB</small></span><input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
          <div className="hw-form-actions"><Button type="submit" disabled={aiBusy}><Upload size={16} /> {aiBusy ? "Uploading…" : "Upload textbook"}</Button></div>
        </form>
        <div className="hw-book-grid">{textbooks.map((book) => <article className="hw-book" key={book.id}><div className="hw-book-cover"><BookMarked size={35} /></div><div><b>{book.subject} · {book.class_name}</b><span>{book.class_name} · {book.subject} · {book.medium}</span><small>{book.file_name} · {book.board}</small></div><Button tone="outline" disabled={aiBusy || lessonPlans.some((p) => p.textbook_id === book.id)} onClick={() => generateLessonPlan(book)}><Sparkles size={15} /> {lessonPlans.some((p) => p.textbook_id === book.id) ? "Plan created" : "Generate AI Lesson Plan"}</Button></article>)}{!textbooks.length && <p className="hw-empty">No textbooks uploaded yet. Upload a PDF above to begin.</p>}</div>
      </section>}

      {view === "Lesson Plans" && <section className="hw-panel">
        <SectionHead icon={BookMarked} title="AI Lesson Plans" note="Choose a plan created from an uploaded textbook, verify the lesson outline, then select the lessons for a paper." action={<Button tone="outline" onClick={() => go("Textbook Library")}>Upload textbook</Button>} />
        {!lessonPlans.length && <p className="hw-empty">Upload a subject textbook first. Its AI lesson plan will appear here after generation.</p>}
        <div className="hw-book-grid">{lessonPlans.map((plan) => <article className="hw-book" key={plan.id}><div className="hw-book-cover"><BookMarked size={35} /></div><div><b>{plan.title}</b><span>{plan.class_name} · {plan.subject} · {plan.academic_year}</span><small>{plan.textbook_name} · {plan.status}</small></div><Button tone={activePlan?.id === plan.id ? "primary" : "outline"} onClick={() => { setActivePlan(plan); setSelectedLessons([]); setSubject(plan.subject); setPaper((old) => ({ ...old, className: plan.class_name, subject: plan.subject })); }}>Choose plan</Button></article>)}</div>
        {activePlan && <div className="hw-plan-review"><label>Plan title<input value={activePlan.title} onChange={(e) => setActivePlan((old) => ({ ...old, title: e.target.value }))} /></label><label>Summary<textarea rows="2" value={activePlan.summary} onChange={(e) => setActivePlan((old) => ({ ...old, summary: e.target.value }))} /></label><div className="hw-lesson-picks"><b>AI learning objectives</b>{(activePlan.learning_objectives || []).map((x, i) => <p key={i}>• {x}</p>)}</div><h4>Review and select lessons</h4><div className="hw-lessons">{activePlan.lessons.map((lesson, i) => <div key={lesson.id} className="hw-lesson"><input type="checkbox" checked={selectedLessons.includes(lesson.id)} onChange={() => toggleLesson(lesson.id)} /><span className="hw-lesson-num">{String(i + 1).padStart(2, "0")}</span><span><input aria-label="Lesson title" value={lesson.title} onChange={(e) => setActivePlan((old) => ({ ...old, lessons: old.lessons.map((x) => x.id === lesson.id ? { ...x, title: e.target.value } : x) }))} /><small>{(lesson.subtopics || []).join(" · ") || "No subtopics listed"}</small></span><em>Pages {lesson.page_start || "—"}–{lesson.page_end || "—"}</em></div>)}</div><div className="hw-form-actions"><Button tone="outline" disabled={aiBusy} onClick={saveLessonPlan}><Check size={15} /> Save reviewed plan</Button><div className="hw-selected"><b>{selectedLessons.length} lessons selected</b><Button disabled={!selectedLessons.length} onClick={() => { setPaper((old) => ({ ...old, className: activePlan.class_name, subject: activePlan.subject })); go("Question Paper"); }}>Create AI Question Paper</Button></div></div></div>}
      </section>}

      {view === "Topic & Lesson Bank" && <section className="hw-panel">
        <SectionHead icon={BookOpen} title="Select Topics / Lessons" note={activePlan ? `Selected lesson plan: ${activePlan.title}` : "Choose a textbook-generated lesson plan before selecting lessons."} action={<Button tone="outline" onClick={() => go("Lesson Plans")}>Choose lesson plan</Button>} />
        {activePlan ? <><div className="hw-toolbar"><label className="hw-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search topic or lesson" /></label><Button tone="outline" onClick={() => setSelectedLessons(activePlan.lessons.map((x) => x.id))}>Select all</Button><Button tone="outline" onClick={() => setSelectedLessons([])}>Clear</Button></div>
          <div className="hw-lessons">{activePlan.lessons.filter((x) => !search || x.title.toLowerCase().includes(search.toLowerCase())).map((lesson, i) => <label key={lesson.id} className="hw-lesson"><input type="checkbox" checked={selectedLessons.includes(lesson.id)} onChange={() => toggleLesson(lesson.id)} /><span className="hw-lesson-num">{String(i + 1).padStart(2, "0")}</span><span><b>{lesson.title}</b><small>{(lesson.subtopics || []).join(" · ")}</small></span><em>Pages {lesson.page_start || "—"}–{lesson.page_end || "—"}</em></label>)}</div>
          <div className="hw-selected"><b>{selectedLessons.length} lessons selected</b><Button disabled={!selectedLessons.length} onClick={() => go("Question Paper")}>Continue to AI Question Paper</Button></div></> : <p className="hw-empty">Upload a textbook and generate its AI lesson plan first.</p>}
      </section>}

      {view === "Question Bank" && <section className="hw-panel">
        <SectionHead icon={FileQuestion} title="Question Bank" note="Questions are tagged by lesson, type and difficulty. Review before assigning." action={<Button onClick={() => setNewQuestion("New question about " + (store.lessons.find((x) => x.id === selectedLessons[0])?.title || subject))}><Plus size={16} /> Add a question</Button>} />
        <label className="hw-search hw-wide-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search questions or lessons" /></label>
        {newQuestion && <div className="hw-inline-add"><input value={newQuestion} onChange={(e) => setNewQuestion(e.target.value)} aria-label="New question text" /><Button onClick={() => { setStore((old) => ({ ...old, questions: [{ id: uid(), lessonId: selectedLessons[0] || "l1", type: "Short Answer", difficulty: "Medium", text: newQuestion, answer: "Teacher answer required", marks: 2 }, ...old.questions] })); setNewQuestion(""); toast.success("Question added to the local question bank."); }}>Save question</Button><Button tone="ghost" onClick={() => setNewQuestion("")}><X size={16} /></Button></div>}
        <div className="hw-question-list">{filteredQuestions.map((q, i) => <article className="hw-question" key={q.id}><span className="hw-q-num">{String(i + 1).padStart(2, "0")}</span><div><b>{q.text}</b><small>{store.lessons.find((x) => x.id === q.lessonId)?.title || "Lesson"} · {q.type} · {q.difficulty} · {q.marks} marks</small></div><button className="hw-icon-btn" aria-label="Remove question" onClick={() => setStore((old) => ({ ...old, questions: old.questions.filter((x) => x.id !== q.id) }))}><Trash2 size={15} /></button></article>)}</div>
      </section>}

      {(view === "Create Homework" || view === "Create Assignment") && <section className="hw-panel">
        <SectionHead icon={view === "Create Homework" ? ClipboardList : ListChecks} title={view} note="Choose lessons and configure what students need to complete." />
        <div className="hw-switch"><button className={view === "Create Homework" ? "active" : ""} onClick={() => { setPlan({ ...plan, kind: "Homework" }); go("Create Homework"); }}>Homework</button><button className={view === "Create Assignment" ? "active" : ""} onClick={() => { setPlan({ ...plan, kind: "Assignment" }); go("Create Assignment"); }}>Assignment</button></div>
        <form className="hw-form" onSubmit={(e) => saveWork(e, "Draft")}>
          <label>Title<input value={plan.title} onChange={(e) => setPlan({ ...plan, title: e.target.value })} placeholder="Auto title from selected lesson" /></label>
          <label>Class<select value={plan.className} onChange={(e) => setPlan({ ...plan, className: e.target.value })}>{classFallback.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Subject<select value={plan.subject} onChange={(e) => setPlan({ ...plan, subject: e.target.value })}>{["Mathematics", "English", "Marathi", "Hindi", "Science", "Social Studies", "EVS"].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Question type<select value={plan.type} onChange={(e) => setPlan({ ...plan, type: e.target.value })}>{TYPES.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Question count<input type="number" min="1" max="100" value={plan.count} onChange={(e) => setPlan({ ...plan, count: e.target.value })} /></label>
          <label>Total marks<input type="number" min="1" max="500" value={plan.marks} onChange={(e) => setPlan({ ...plan, marks: e.target.value })} /></label>
          <label>Difficulty<select value={plan.difficulty} onChange={(e) => setPlan({ ...plan, difficulty: e.target.value })}><option>Easy</option><option>Medium</option><option>Hard</option></select></label>
          <label>Submission type<select value={plan.submission} onChange={(e) => setPlan({ ...plan, submission: e.target.value })}><option>Notebook</option><option>Online</option></select></label>
          <label>Due date &amp; time<input required type="datetime-local" value={plan.due} onChange={(e) => setPlan({ ...plan, due: e.target.value })} /></label>
          <label>Assign to<select value={plan.audience} onChange={(e) => setPlan({ ...plan, audience: e.target.value })}><option>Entire Class</option><option>Section A</option><option>Section B</option></select></label>
          <div className="hw-lesson-picks"><b>Select lessons</b>{(activePlan?.lessons || []).map((lesson) => <label key={lesson.id}><input type="checkbox" checked={selectedLessons.includes(lesson.id)} onChange={() => toggleLesson(lesson.id)} /> {lesson.title}</label>)}</div>
          <div className="hw-form-actions"><Button tone="outline" type="submit"><Pencil size={16} /> Save Draft</Button><Button type="button" onClick={(e) => saveWork(e, "Published")}><Send size={16} /> Preview &amp; Publish</Button></div>
        </form>
      </section>}

      {view === "Question Paper" && <section className="hw-panel">
        <SectionHead icon={FileText} title="Bulk Question Paper Generator" note="Create a paper from selected lessons, review the preview and send it for approval." />
        <div className="hw-form hw-paper-settings">
          <label>Exam term<select value={paper.exam} onChange={(e) => setPaper({ ...paper, exam: e.target.value })}><option>Unit Test</option><option>Mid Term</option><option>Final Term</option><option>Practice Test</option></select></label>
          <label>Class<select value={activePlan?.class_name || paper.className} disabled={Boolean(activePlan)} onChange={(e) => setPaper({ ...paper, className: e.target.value })}>{classFallback.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Subject<select value={activePlan?.subject || paper.subject} disabled={Boolean(activePlan)} onChange={(e) => setPaper({ ...paper, subject: e.target.value })}>{["Mathematics", "English", "Marathi", "Hindi", "Science", "Social Studies", "EVS"].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Duration (minutes)<input type="number" min="15" max="300" value={paper.duration} onChange={(e) => setPaper({ ...paper, duration: e.target.value })} /></label>
        </div>
        <div className="hw-generator-grid"><div><b>Lessons / topics · {activePlan?.title || "Choose a lesson plan first"}</b>{(activePlan?.lessons || []).map((x) => <label className="hw-check-row" key={x.id}><input type="checkbox" checked={selectedLessons.includes(x.id)} onChange={() => toggleLesson(x.id)} />{x.title}<small>Pages {x.page_start || "—"}–{x.page_end || "—"}</small></label>)}{!activePlan && <Button tone="outline" onClick={() => go("Lesson Plans")}>Choose AI lesson plan</Button>}</div><div><b>Question paper pattern</b><div className="hw-table-wrap"><table className="hw-table"><thead><tr><th>Type</th><th>Count</th><th>Marks each</th><th>Total</th></tr></thead><tbody>{TYPES.map((type) => <tr key={type}><td>{type}</td><td><input type="number" min="0" max="100" value={paper.pattern[type].count} onChange={(e) => setPaper({ ...paper, pattern: { ...paper.pattern, [type]: { ...paper.pattern[type], count: Number(e.target.value) } } })} /></td><td><input type="number" min="1" max="50" value={paper.pattern[type].marks} onChange={(e) => setPaper({ ...paper, pattern: { ...paper.pattern, [type]: { ...paper.pattern[type], marks: Number(e.target.value) } } })} /></td><td>{paper.pattern[type].count * paper.pattern[type].marks}</td></tr>)}</tbody><tfoot><tr><th colSpan="3">Total marks</th><th>{totalMarks}</th></tr></tfoot></table></div><label className="hw-instructions">Instructions<textarea rows="2" value={paper.instructions} onChange={(e) => setPaper({ ...paper, instructions: e.target.value })} /></label></div></div>
        <div className="hw-form-actions"><Button onClick={makePaper} disabled={aiBusy || !activePlan || !selectedLessons.length}><Sparkles size={16} /> {aiBusy ? "AI is creating your paper…" : "Generate AI Question Paper & Answer Key"}</Button></div>
        {shownPaper && <div className="hw-paper-preview"><div className="hw-paper-toolbar"><b>Question Paper Preview · {shownPaper.status}{shownPaper.version ? ` · v${shownPaper.version}` : ""}</b><span><Button tone="outline" onClick={() => window.print()}><Printer size={15} /> Print / Save PDF</Button><Button tone="outline" onClick={() => go("Answer Key")}><Eye size={15} /> Answer Key</Button></span></div><div className="hw-paper-sheet"><div className="hw-paper-brand"><img src={LOGO} alt="School of Ethics logo" /><h2>School of Ethics, Kangaon</h2></div><h3>{shownPaper.title}</h3><p>{shownPaper.class_name} · {shownPaper.subject} · {shownPaper.academic_year} · {shownPaper.marks} Marks · {shownPaper.duration_minutes} Minutes</p><hr /><p>{shownPaper.instructions}</p>{(shownPaper.questions || []).map((q, i) => <div className="hw-paper-question" key={q.id}><b>{i + 1}. [{q.type}]</b> {activePaper?.status === "Pending Approval" ? <textarea rows="2" value={q.text} onChange={(e) => setActivePaper((old) => ({ ...old, questions: old.questions.map((item) => item.id === q.id ? { ...item, text: e.target.value } : item) }))} /> : q.text} <em>({q.marks} marks)</em></div>)}</div>{activePaper?.status === "Pending Approval" && <div className="hw-form-actions"><Button tone="outline" disabled={aiBusy} onClick={saveQuestionEdits}><Check size={15} /> Save question edits</Button>{canApprove && <Button onClick={() => decidePaper(activePaper.id)}><CircleCheck size={15} /> Principal approve &amp; lock</Button>}</div>}</div>}
      </section>}

      {view === "Answer Key" && <section className="hw-panel">
        <SectionHead icon={ShieldCheck} title="Teacher Answer Key & Student Answer Sheet" note="Confidential AI answers are shown to authorized staff only." action={<Button tone="outline" onClick={() => window.print()}><Printer size={15} /> Print</Button>} />
        <div className="hw-answer-grid"><article><h3><ShieldCheck size={17} /> Teacher Answer Key · {shownPaper?.title || "Choose a generated paper"}</h3>{(shownPaper?.questions || []).map((q, i) => <div className="hw-answer" key={q.id}><b>{i + 1}. {q.text}</b>{activePaper?.status === "Pending Approval" ? <textarea rows="2" aria-label="Answer key" value={q.answer} onChange={(e) => setActivePaper((old) => ({ ...old, questions: old.questions.map((item) => item.id === q.id ? { ...item, answer: e.target.value } : item) }))} /> : <p>Answer: {q.answer}</p>}<small>{q.marks} marks · {q.difficulty}</small></div>)}{activePaper?.status === "Pending Approval" && <Button tone="outline" onClick={saveQuestionEdits} disabled={aiBusy}>Save answer edits</Button>}</article><article><h3><FileText size={17} /> Student Answer Sheet</h3><p>School of Ethics, Kangaon</p><p>Student name: __________________________</p><p>Roll number: __________ Class: {paper.className} Subject: {paper.subject}</p>{Array.from({ length: Math.max(4, Math.min(12, shownPaper?.questions?.length || 0)) }, (_, i) => <div className="hw-writing-line" key={i}>{i + 1}. __________________________________________________________</div>)}</article></div>
      </section>}

      {view === "Reports & Approvals" && <section className="hw-panel">
        <SectionHead icon={BarChart3} title="Reports & Approvals" note="Review question papers generated from approved lesson plans." />
        <div className="hw-approval-summary"><Stat icon={ClipboardList} label="Published homework / assignments" value={dueWork} color="green" /><Stat icon={Clock3} label="Awaiting principal approval" value={pending} color="orange" /><Stat icon={CircleCheck} label="Approved papers" value={papers.filter((x) => x.status === "Approved").length} color="purple" /></div>
        <h3 className="hw-subhead">Examination Paper Approvals</h3>
        <div className="hw-table-wrap"><table className="hw-table"><thead><tr><th>Paper</th><th>Class · Subject</th><th>Marks</th><th>Status</th><th>Action</th></tr></thead><tbody>{papers.map((x) => <tr key={x.id}><td><b>{x.title}</b></td><td>{x.class_name} · {x.subject}</td><td>{x.marks}</td><td><span className={"hw-status " + x.status.toLowerCase().replace(" ", "-")}>{x.status}</span></td><td>{x.status === "Pending Approval" && canApprove ? <Button tone="outline" onClick={() => decidePaper(x.id)}><Check size={14} /> Approve</Button> : <Button tone="outline" onClick={() => { setActivePaper(x); go("Question Paper"); }}>Review</Button>}</td></tr>)}{!papers.length && <tr><td colSpan="5" className="hw-empty">No question papers created yet.</td></tr>}</tbody></table></div>
        <h3 className="hw-subhead">Homework &amp; Assignments</h3>
        <div className="hw-table-wrap"><table className="hw-table"><thead><tr><th>Title</th><th>Type</th><th>Class · Subject</th><th>Due</th><th>Status</th><th>Student responses</th></tr></thead><tbody>{homeworkItems.map((x) => <tr key={x.id}><td><b>{x.title}</b></td><td>{x.kind}</td><td>{x.class_name}{x.section ? ` · Section ${x.section}` : ""} · {x.subject}</td><td>{moneyDate(x.due_at)}</td><td><span className={"hw-status " + x.status.toLowerCase().replace(" ", "-")}>{x.status}</span></td><td>{x.submission_count || 0} submitted</td></tr>)}</tbody></table></div>
      </section>}
      <p className="hw-disclaimer">Published homework and assignments are stored on the ERP server and appear in the linked Student / Parent app accounts.</p>
    </div>
  );
}

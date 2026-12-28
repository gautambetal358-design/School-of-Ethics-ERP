import { useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { toast } from "sonner";
import {
  BookOpen, ClipboardList, FileQuestion, GraduationCap, LibraryBig, ListChecks, Plus,
  Search, Send, FileText, Pencil, Trash2, Printer, Download, CircleCheck, Clock3,
  Users, BarChart3, Upload, Sparkles, Check, X, Eye, FileUp, BookMarked, ShieldCheck
} from "lucide-react";
import { LOGO } from "@/erp/ui";
import "./HomeworkAssignments.css";

const KEY = "soe_homework_assignment_workspace_v1";
const INITIAL = {
  books: [{ id: "book-demo", title: "Mathematics Standard V", year: "2026-2027", board: "Maharashtra State Board", className: "Class 5", medium: "English", subject: "Mathematics", fileName: "Mathematics_Std5.pdf", added: "2026-12-20" }],
  lessons: [
    { id: "l1", title: "Numbers and Numeration", pages: "1–18", subject: "Mathematics", className: "Class 5" },
    { id: "l2", title: "Addition and Subtraction", pages: "19–36", subject: "Mathematics", className: "Class 5" },
    { id: "l3", title: "Multiplication", pages: "37–54", subject: "Mathematics", className: "Class 5" },
    { id: "l4", title: "Division", pages: "55–72", subject: "Mathematics", className: "Class 5" },
    { id: "l5", title: "Fractions", pages: "73–90", subject: "Mathematics", className: "Class 5" },
    { id: "l6", title: "Geometry", pages: "91–112", subject: "Mathematics", className: "Class 5" },
  ],
  questions: [
    { id: "q1", lessonId: "l1", type: "MCQ", difficulty: "Easy", text: "The place value of 7 in 4,729 is ____.", answer: "700", marks: 1 },
    { id: "q2", lessonId: "l2", type: "Short Answer", difficulty: "Easy", text: "125 + 237 = ____.", answer: "362", marks: 2 },
    { id: "q3", lessonId: "l3", type: "Short Answer", difficulty: "Medium", text: "Find 6 × 8.", answer: "48", marks: 2 },
    { id: "q4", lessonId: "l5", type: "Long Answer", difficulty: "Medium", text: "Show two equivalent fractions for 1/2.", answer: "2/4 and 3/6", marks: 4 },
  ],
  work: [
    { id: "w1", kind: "Homework", title: "Addition and Subtraction", className: "Class 5", subject: "Mathematics", due: "2027-01-10T17:00", questions: 10, marks: 20, status: "Published", submission: "Notebook", lessons: ["l1", "l2"] },
    { id: "w2", kind: "Assignment", title: "Fractions Practice", className: "Class 5", subject: "Mathematics", due: "2027-01-15T17:00", questions: 12, marks: 30, status: "Draft", submission: "Online", lessons: ["l5"] },
  ],
  papers: []
};
const readStore = () => { try { const saved = JSON.parse(localStorage.getItem(KEY)); return saved && Array.isArray(saved.books) ? saved : INITIAL; } catch { return INITIAL; } };
const VIEWS = [
  ["Overview", GraduationCap], ["Textbook Library", LibraryBig], ["Topic & Lesson Bank", BookOpen],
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
  const canApprove = ["admin", "principal"].includes(me?.role);
  const [store, setStore] = useState(readStore);
  const [view, setView] = useState("Overview");
  const [search, setSearch] = useState("");
  const [subject, setSubject] = useState("Mathematics");
  const [selectedLessons, setSelectedLessons] = useState(["l1", "l2"]);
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
  const dueWork = store.work.filter((x) => x.status === "Published").length;
  const pending = store.papers.filter((x) => x.status === "Pending Approval").length;

  useEffect(() => { localStorage.setItem(KEY, JSON.stringify(store)); }, [store]);
  const setWork = (change) => setStore((old) => ({ ...old, work: change(old.work) }));
  const toggleLesson = (id) => setSelectedLessons((old) => old.includes(id) ? old.filter((x) => x !== id) : [...old, id]);
  const go = (name) => setView(name);
  const uploadBook = (event) => {
    event.preventDefault();
    if (!file) return toast.error("Choose a PDF textbook first.");
    if (file.type !== "application/pdf" && !file.name.toLowerCase().endsWith(".pdf")) return toast.error("Upload a PDF textbook.");
    const book = { id: uid(), title: upload.subject + " " + upload.className, year: meta?.academic_year || "2026-2027", board: upload.board, className: upload.className, medium: upload.medium, subject: upload.subject, fileName: file.name, added: new Date().toISOString().slice(0, 10) };
    setStore((old) => ({ ...old, books: [book, ...old.books] }));
    setSubject(upload.subject);
    setFile(null);
    event.currentTarget.reset();
    toast.success("Textbook added. Review the sample lesson list and correct it before use.");
    setView("Topic & Lesson Bank");
  };
  const saveWork = (event, status = "Draft") => {
    event?.preventDefault();
    const title = plan.title.trim() || (selectedLessons.map((id) => store.lessons.find((l) => l.id === id)?.title).filter(Boolean).join(" & ") || plan.subject) + " Practice";
    if (status === "Published" && !plan.due) return toast.error("Choose a submission date and time before publishing.");
    if (!selectedLessons.length) return toast.error("Select at least one lesson.");
    const item = { id: uid(), ...plan, title, count: Number(plan.count), marks: Number(plan.marks), lessons: selectedLessons, status };
    setWork((old) => [item, ...old]);
    setPlan((old) => ({ ...old, title: "" }));
    toast.success(status === "Published" ? "Published to the local Homework & Assignment list." : "Draft saved on this browser.");
    setView("Reports & Approvals");
  };
  const makePaper = () => {
    if (!selectedLessons.length) return toast.error("Select lessons for this paper.");
    const generated = { id: uid(), title: paper.exam + " Examination", className: paper.className, subject: paper.subject, year: meta?.academic_year || "2026-2027", duration: Number(paper.duration), marks: totalMarks, instructions: paper.instructions, lessons: selectedLessons, status: "Pending Approval", created: new Date().toISOString(), pattern: paper.pattern };
    setStore((old) => ({ ...old, papers: [generated, ...old.papers] }));
    setActivePaper(generated);
    toast.success("Paper draft generated. Review it and request principal approval.");
  };
  const decidePaper = (id, status) => {
    setStore((old) => ({ ...old, papers: old.papers.map((x) => x.id === id ? { ...x, status, approvedOn: new Date().toISOString() } : x) }));
    setActivePaper((old) => old?.id === id ? { ...old, status } : old);
    toast.success(status === "Approved" ? "Paper approved and locked as a new version." : "Paper sent back to draft.");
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
        <Stat icon={LibraryBig} label="Textbooks" value={store.books.length} color="blue" />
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
          {store.papers.filter((x) => x.status === "Pending Approval").length ? store.papers.filter((x) => x.status === "Pending Approval").map((x) => <div className="hw-approval-row" key={x.id}><span><b>{x.title}</b><small>{x.className} · {x.subject} · {x.marks} marks</small></span><Button tone="outline" onClick={() => { setActivePaper(x); go("Question Paper"); }}>Review</Button></div>) : <p className="hw-muted">No papers waiting for approval.</p>}
        </section>
      </div>}

      {view === "Textbook Library" && <section className="hw-panel">
        <SectionHead icon={FileUp} title="Upload Subject Textbook" note="Add a PDF and verify the lesson list before assigning work." />
        <form className="hw-form" onSubmit={uploadBook}>
          <label>Academic year<input value={meta?.academic_year || "2026-2027"} disabled /></label>
          <label>Board<select value={upload.board} onChange={(e) => setUpload({ ...upload, board: e.target.value })}><option>Maharashtra State Board</option><option>CBSE</option><option>Other</option></select></label>
          <label>Class<select value={upload.className} onChange={(e) => setUpload({ ...upload, className: e.target.value })}>{classFallback.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Medium<select value={upload.medium} onChange={(e) => setUpload({ ...upload, medium: e.target.value })}><option>English</option><option>Marathi</option><option>Hindi</option></select></label>
          <label>Subject<select value={upload.subject} onChange={(e) => setUpload({ ...upload, subject: e.target.value })}>{["Mathematics", "English", "Marathi", "Hindi", "Science", "Social Studies", "EVS"].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="hw-file"><span><Upload size={22} /><b>{file ? file.name : "Choose a PDF textbook"}</b><small>PDF format · local browser prototype</small></span><input type="file" accept="application/pdf,.pdf" onChange={(e) => setFile(e.target.files?.[0] || null)} /></label>
          <div className="hw-form-actions"><Button type="submit"><Upload size={16} /> Add textbook &amp; review lessons</Button></div>
        </form>
        <div className="hw-book-grid">{store.books.map((book) => <article className="hw-book" key={book.id}><div className="hw-book-cover"><BookMarked size={35} /></div><div><b>{book.title}</b><span>{book.className} · {book.subject} · {book.medium}</span><small>{book.fileName} · {book.board}</small></div><Button tone="outline" onClick={() => { setSubject(book.subject); go("Topic & Lesson Bank"); }}>Lessons</Button></article>)}</div>
      </section>}

      {view === "Topic & Lesson Bank" && <section className="hw-panel">
        <SectionHead icon={BookOpen} title="Select Topics / Lessons" note="Select one or more lessons to prepare homework, assignments or question papers." />
        <div className="hw-toolbar"><select value={upload.className} onChange={(e) => setUpload({ ...upload, className: e.target.value })}>{classFallback.map((c) => <option key={c}>{c}</option>)}</select><select value={subject} onChange={(e) => setSubject(e.target.value)}>{["Mathematics", "English", "Marathi", "Hindi", "Science", "Social Studies", "EVS"].map((x) => <option key={x}>{x}</option>)}</select><label className="hw-search"><Search size={16} /><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search topic or lesson" /></label><Button tone="outline" onClick={() => setSelectedLessons(filteredLessons.map((x) => x.id))}>Select all</Button><Button tone="outline" onClick={() => setSelectedLessons([])}>Clear</Button></div>
        <div className="hw-inline-add"><input value={newLesson} onChange={(e) => setNewLesson(e.target.value)} placeholder="Add a lesson / topic from the textbook" aria-label="New lesson title" /><Button tone="outline" onClick={() => { const title = newLesson.trim(); if (!title) return toast.error("Enter a lesson title."); if (store.lessons.some((x) => x.subject === subject && x.title.toLowerCase() === title.toLowerCase())) return toast.error("That lesson is already listed."); const item = { id: uid(), title, pages: "—", subject, className: upload.className }; setStore((old) => ({ ...old, lessons: [...old.lessons, item] })); setSelectedLessons((old) => [...old, item.id]); setNewLesson(""); toast.success("Lesson added. Verify it against the textbook before use."); }}><Plus size={15} /> Add lesson</Button></div>
        <div className="hw-lessons">{filteredLessons.length ? filteredLessons.map((lesson, i) => <label key={lesson.id} className="hw-lesson"><input type="checkbox" checked={selectedLessons.includes(lesson.id)} onChange={() => toggleLesson(lesson.id)} /><span className="hw-lesson-num">{String(i + 1).padStart(2, "0")}</span><span><b>{lesson.title}</b><small>{lesson.subject} · {lesson.className}</small></span><em>Pages {lesson.pages}</em></label>) : <p className="hw-empty">No lessons for this subject yet. Add or review a textbook first.</p>}</div>
        <div className="hw-selected"><b>{selectedLessons.length} lessons selected</b><div><Button tone="outline" onClick={() => { setPlan({ ...plan, kind: "Homework", subject, className: upload.className }); go("Create Homework"); }}>Create Homework</Button><Button tone="outline" onClick={() => { setPlan({ ...plan, kind: "Assignment", subject, className: upload.className }); go("Create Assignment"); }}>Create Assignment</Button><Button onClick={() => { setPaper({ ...paper, subject, className: upload.className }); go("Question Paper"); }}>Question Paper</Button></div></div>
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
          <label>Submission type<select value={plan.submission} onChange={(e) => setPlan({ ...plan, submission: e.target.value })}><option>Notebook</option><option>Online</option><option>File upload</option></select></label>
          <label>Due date &amp; time<input required type="datetime-local" value={plan.due} onChange={(e) => setPlan({ ...plan, due: e.target.value })} /></label>
          <label>Assign to<select value={plan.audience} onChange={(e) => setPlan({ ...plan, audience: e.target.value })}><option>Entire Class</option><option>Section A</option><option>Section B</option><option>Selected Students</option></select></label>
          <div className="hw-lesson-picks"><b>Select lessons</b>{store.lessons.filter((x) => x.subject === plan.subject).map((lesson) => <label key={lesson.id}><input type="checkbox" checked={selectedLessons.includes(lesson.id)} onChange={() => toggleLesson(lesson.id)} /> {lesson.title}</label>)}</div>
          <div className="hw-form-actions"><Button tone="outline" type="submit"><Pencil size={16} /> Save Draft</Button><Button type="button" onClick={(e) => saveWork(e, "Published")}><Send size={16} /> Preview &amp; Publish</Button></div>
        </form>
      </section>}

      {view === "Question Paper" && <section className="hw-panel">
        <SectionHead icon={FileText} title="Bulk Question Paper Generator" note="Create a paper from selected lessons, review the preview and send it for approval." />
        <div className="hw-form hw-paper-settings">
          <label>Exam term<select value={paper.exam} onChange={(e) => setPaper({ ...paper, exam: e.target.value })}><option>Unit Test</option><option>Mid Term</option><option>Final Term</option><option>Practice Test</option></select></label>
          <label>Class<select value={paper.className} onChange={(e) => setPaper({ ...paper, className: e.target.value })}>{classFallback.map((c) => <option key={c}>{c}</option>)}</select></label>
          <label>Subject<select value={paper.subject} onChange={(e) => setPaper({ ...paper, subject: e.target.value })}>{["Mathematics", "English", "Marathi", "Hindi", "Science", "Social Studies", "EVS"].map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>Duration (minutes)<input type="number" min="15" max="300" value={paper.duration} onChange={(e) => setPaper({ ...paper, duration: e.target.value })} /></label>
        </div>
        <div className="hw-generator-grid"><div><b>Lessons / topics</b>{store.lessons.filter((x) => x.subject === paper.subject).map((x) => <label className="hw-check-row" key={x.id}><input type="checkbox" checked={selectedLessons.includes(x.id)} onChange={() => toggleLesson(x.id)} />{x.title}<small>Pages {x.pages}</small></label>)}</div><div><b>Question paper pattern</b><div className="hw-table-wrap"><table className="hw-table"><thead><tr><th>Type</th><th>Count</th><th>Marks each</th><th>Total</th></tr></thead><tbody>{TYPES.map((type) => <tr key={type}><td>{type}</td><td><input type="number" min="0" max="100" value={paper.pattern[type].count} onChange={(e) => setPaper({ ...paper, pattern: { ...paper.pattern, [type]: { ...paper.pattern[type], count: Number(e.target.value) } } })} /></td><td><input type="number" min="1" max="50" value={paper.pattern[type].marks} onChange={(e) => setPaper({ ...paper, pattern: { ...paper.pattern, [type]: { ...paper.pattern[type], marks: Number(e.target.value) } } })} /></td><td>{paper.pattern[type].count * paper.pattern[type].marks}</td></tr>)}</tbody><tfoot><tr><th colSpan="3">Total marks</th><th>{totalMarks}</th></tr></tfoot></table></div><label className="hw-instructions">Instructions<textarea rows="2" value={paper.instructions} onChange={(e) => setPaper({ ...paper, instructions: e.target.value })} /></label></div></div>
        <div className="hw-form-actions"><Button onClick={makePaper}><Sparkles size={16} /> Generate draft &amp; answer key</Button></div>
        {(activePaper || store.papers[0]) && <div className="hw-paper-preview"><div className="hw-paper-toolbar"><b>Question Paper Preview · {activePaper?.status || store.papers[0]?.status}</b><span><Button tone="outline" onClick={() => window.print()}><Printer size={15} /> Print</Button><Button tone="outline" onClick={() => go("Answer Key")}><Eye size={15} /> Answer Key</Button></span></div><div className="hw-paper-sheet"><div className="hw-paper-brand"><img src={LOGO} alt="School of Ethics logo" /><h2>School of Ethics, Kangaon</h2></div><h3>{(activePaper || store.papers[0]).title}</h3><p>{(activePaper || store.papers[0]).className} · {(activePaper || store.papers[0]).subject} · {meta?.academic_year} · {totalMarks} Marks · {paper.duration} Minutes</p><hr /><p>{paper.instructions}</p>{store.questions.filter((q) => selectedLessons.includes(q.lessonId)).map((q, i) => <p key={q.id}><b>{i + 1}.</b> {q.text} <em>({q.marks} marks)</em></p>)}</div>{activePaper?.status === "Pending Approval" && <div className="hw-form-actions"><Button tone="outline" onClick={() => decidePaper(activePaper.id, "Draft")}><X size={15} /> Return to draft</Button>{canApprove && <Button onClick={() => decidePaper(activePaper.id, "Approved")}><CircleCheck size={15} /> Principal approve &amp; lock</Button>}</div>}</div>}
      </section>}

      {view === "Answer Key" && <section className="hw-panel">
        <SectionHead icon={ShieldCheck} title="Teacher Answer Key & Student Answer Sheet" note="Confidential answers stay on this browser prototype; students do not see this screen." action={<Button tone="outline" onClick={() => window.print()}><Printer size={15} /> Print</Button>} />
        <div className="hw-answer-grid"><article><h3><ShieldCheck size={17} /> Teacher Answer Key</h3>{store.questions.filter((q) => selectedLessons.includes(q.lessonId)).map((q, i) => <div className="hw-answer" key={q.id}><b>{i + 1}. {q.text}</b><p>Answer: {q.answer}</p><small>{q.marks} marks · {q.difficulty}</small></div>)}</article><article><h3><FileText size={17} /> Student Answer Sheet</h3><p>School of Ethics, Kangaon</p><p>Student name: __________________________</p><p>Roll number: __________ Class: {paper.className} Subject: {paper.subject}</p>{Array.from({ length: Math.max(4, Math.min(12, store.questions.filter((q) => selectedLessons.includes(q.lessonId)).length)) }, (_, i) => <div className="hw-writing-line" key={i}>{i + 1}. __________________________________________________________</div>)}</article></div>
      </section>}

      {view === "Reports & Approvals" && <section className="hw-panel">
        <SectionHead icon={BarChart3} title="Reports & Approvals" note="Review drafts, published work and official examination papers." />
        <div className="hw-approval-summary"><Stat icon={ClipboardList} label="Published homework / assignments" value={dueWork} color="green" /><Stat icon={Clock3} label="Awaiting principal approval" value={pending} color="orange" /><Stat icon={CircleCheck} label="Approved papers" value={store.papers.filter((x) => x.status === "Approved").length} color="purple" /></div>
        <h3 className="hw-subhead">Examination Paper Approvals</h3>
        <div className="hw-table-wrap"><table className="hw-table"><thead><tr><th>Paper</th><th>Class · Subject</th><th>Marks</th><th>Status</th><th>Action</th></tr></thead><tbody>{store.papers.map((x) => <tr key={x.id}><td><b>{x.title}</b></td><td>{x.className} · {x.subject}</td><td>{x.marks}</td><td><span className={"hw-status " + x.status.toLowerCase().replace(" ", "-")}>{x.status}</span></td><td>{x.status === "Pending Approval" && canApprove ? <Button tone="outline" onClick={() => decidePaper(x.id, "Approved")}><Check size={14} /> Approve</Button> : <Button tone="outline" onClick={() => { setActivePaper(x); go("Question Paper"); }}>Review</Button>}</td></tr>)}{!store.papers.length && <tr><td colSpan="5" className="hw-empty">No question papers created yet.</td></tr>}</tbody></table></div>
        <h3 className="hw-subhead">Homework &amp; Assignments</h3>
        <div className="hw-table-wrap"><table className="hw-table"><thead><tr><th>Title</th><th>Type</th><th>Class · Subject</th><th>Due</th><th>Status</th><th>Action</th></tr></thead><tbody>{store.work.map((x) => <tr key={x.id}><td><b>{x.title}</b></td><td>{x.kind}</td><td>{x.className} · {x.subject}</td><td>{moneyDate(x.due)}</td><td><span className={"hw-status " + x.status.toLowerCase().replace(" ", "-")}>{x.status}</span></td><td><button className="hw-icon-btn" title="Remove locally saved item" onClick={() => deleteWork(x.id)}><Trash2 size={15} /></button></td></tr>)}</tbody></table></div>
      </section>}
      <p className="hw-disclaimer">Prototype data is saved in this browser only. Textbook lesson extraction, AI question generation, student / parent app delivery and server sync need backend APIs.</p>
    </div>
  );
}

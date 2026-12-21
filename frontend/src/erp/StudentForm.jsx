import { useEffect, useState } from "react";
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from "react-router-dom";
import { FileText, GraduationCap, Info, Landmark, RotateCcw, Save, Upload, User, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { errorText, todayIso, useApi } from "@/erp/api";
import { Card, Field, Loading, PageHead, Photo, ClassOptions } from "@/erp/ui";

const BLANK = {
  name: "", admission_no: "", dob: "", gender: "Male", blood_group: "", nationality: "Indian", class_name: "Class 1", section: "A", roll_no: "",
  admission_date: "", previous_school: "", medium: "English", father_name: "", mother_name: "", mobile: "", email: "", address: "",
  emergency_contact: "", medical_condition: "", remarks: "", status: "Active",
  aadhaar_no: "", apaar_id: "", pen_no: "", religion: "", caste: "", caste_category: "", previous_class: "", leaving_certificate_no: "", last_exam_passed: "",
  father_occupation: "", father_income: "", father_mobile: "", mother_occupation: "", mother_income: "", mother_mobile: "",
  bank_account_holder: "", bank_account_no: "", bank_name: "", bank_ifsc: "", birth_place: "", mother_tongue: "", admission_quota: "Regular", enquiry_id: "",
};
const CATEGORIES = ["General", "OBC", "SC", "ST", "VJ/NT", "SBC", "EWS", "Other"];
const DOCS = [["birth_certificate", "Birth Certificate"], ["transfer_certificate", "Transfer Certificate"], ["identity", "Aadhaar / Identity Document"], ["other", "Other Document"]];
const MAX_MB = 8;

// `lockedYear`: the academic year a new student is saved in (Admissions tabs). Without it the year picked in the top bar is used.
export default function StudentForm({ lockedYear = "", embedded = false, enquiry = "" }) {
  const { id } = useParams();
  const { meta } = useOutletContext();
  const api = useApi();
  const navigate = useNavigate();
  const [form, setForm] = useState(id ? null : { ...BLANK, admission_date: todayIso() });
  const [photoId, setPhotoId] = useState("");
  const [files, setFiles] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const enquiryId = useSearchParams()[0].get("enquiry") || enquiry;
  const [twin, setTwin] = useState(null);
  const year = lockedYear || meta.academic_year;
  useEffect(() => {  // coming from the Admissions page: start from the enquiry's details
    if (id || !enquiryId) return;
    api("get", `/admissions/${enquiryId}`).then((e) => { setTwin(e.duplicate); setForm((f) => ({ ...f, enquiry_id: e.id, name: e.student_name || "", father_name: e.name, mobile: e.phone, email: e.email || "", class_name: e.suggested_class, remarks: `${e.source} enquiry ${e.enquiry_no} by ${e.name}` })); }).catch((err) => toast.error(errorText(err)));
  }, [api, id, enquiryId]);

  useEffect(() => {
    if (!id) return;
    api("get", `/students/${id}`).then((s) => { setForm({ ...BLANK, ...Object.fromEntries(Object.keys(BLANK).map((k) => [k, s[k] ?? BLANK[k]])) }); setPhotoId(s.photo_file_id); }).catch((err) => setError(errorText(err)));
  }, [api, id]);

  if (!form) return <Loading error={error} />;
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }), "data-testid": `student-${key.replace(/_/g, "-")}-input` });
  const pick = (kind) => (e) => {
    const file = e.target.files[0];
    if (file && file.size > MAX_MB * 1024 * 1024) { toast.error(`File is larger than ${MAX_MB} MB`); e.target.value = ""; return; }
    setFiles({ ...files, [kind]: file });
  };
  const reset = () => { setForm(id ? form : { ...BLANK, admission_date: todayIso() }); setFiles({}); };

  const save = async (event) => {
    event.preventDefault();
    setSaving(true);
    try {
      const student = id ? await api("put", `/students/${id}`, form) : await api("post", `/students?year=${year}`, { ...form, academic_year: year });
      if (student.added_year) { toast.success(`${student.added_year} added to the record of ${student.name} (${student.admission_no})`); navigate(`/erp/students/${student.id}`); return; }
      const failed = [];
      for (const [kind, file] of Object.entries(files)) {
        if (!file) continue;
        const body = new FormData();
        body.append("kind", kind);
        body.append("file", file);
        try { await api("post", `/students/${student.id}/files`, body); } catch (err) { failed.push(`${file.name}: ${errorText(err)}`); }
      }
      if (failed.length) toast.error(`Student saved, but these uploads failed — ${failed.join("; ")}`, { duration: 9000 });
      else toast.success(id ? "Student updated" : `Student saved (${student.admission_no}). Print the application form for signatures.`);
      navigate(id ? `/erp/students/${student.id}` : `/erp/students/${student.id}/application-form`);
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} data-testid="student-form">
      {!embedded && <><p className="erp-crumbs"><Link to="/erp/students">Students</Link> › {id ? "Edit Student" : "Add Student"}</p>
        <PageHead icon={UserPlus} title={id ? "Edit Student" : "Add Student"} text={id ? "Update this student's record" : "Register a new student in School of Ethics"} /></>}
      {!id && <p className={`erp-yearnote ${year !== meta.current_year ? "past" : ""}`} data-testid="student-form-year">Academic Year: <b>{year}</b>{year !== meta.current_year ? " — previous year record. If the admission number already belongs to a student, this year is added to that student's history." : " (current year)"}</p>}
      {twin && <p className="erp-yearnote past" data-testid="student-form-duplicate">A student named <b>{twin.name}</b> with this phone number already exists (admission no. {twin.admission_no}). <Link className="erp-link" to={`/erp/students/${twin.id}`}>Open that student</Link> instead of saving a second record.</p>}
      <div className="erp-formgrid">
        <Card title="Personal Information" icon={User}>
          <div className="erp-fields">
            <Field label="Full Name" required wide><input required minLength={2} {...bind("name")} placeholder="Student's full name" /></Field>
            <Field label="Admission No."><input {...bind("admission_no")} placeholder="Leave blank to generate automatically" /></Field>
            <Field label="Date of Birth"><input type="date" {...bind("dob")} /></Field>
            <Field label="Gender" required><select {...bind("gender")}><option>Male</option><option>Female</option><option>Other</option></select></Field>
            <Field label="Blood Group"><select {...bind("blood_group")}><option value="">Not known</option>{["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"].map((b) => <option key={b}>{b}</option>)}</select></Field>
            <Field label="Nationality"><input {...bind("nationality")} /></Field>
            <Field label="Birth Place"><input {...bind("birth_place")} /></Field>
            <Field label="Mother Tongue"><input {...bind("mother_tongue")} /></Field>
            <Field label="Status"><select {...bind("status")}>{meta.statuses.map((s) => <option key={s}>{s}</option>)}</select></Field>
            <Field label="Aadhaar No."><input inputMode="numeric" maxLength={14} {...bind("aadhaar_no")} placeholder="12-digit number" /></Field>
            <Field label="APAAR ID / ABC ID"><input {...bind("apaar_id")} /></Field>
            <Field label="PEN No."><input {...bind("pen_no")} placeholder="Permanent Education Number" /></Field>
            <Field label="Religion"><input {...bind("religion")} /></Field>
            <Field label="Caste"><input {...bind("caste")} /></Field>
            <Field label="Caste Category"><select {...bind("caste_category")}><option value="">Select</option>{CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
          </div>
          <div className="erp-upload photo">
            <Photo fileId={files.photo ? "" : photoId} name={form.name} size={86} />
            <label><Upload size={18} /><b>{files.photo ? files.photo.name : "Upload Photo"}</b><span>JPG, PNG or WEBP, up to {MAX_MB} MB</span><input type="file" accept="image/jpeg,image/png,image/webp" onChange={pick("photo")} data-testid="student-photo-input" /></label>
          </div>
        </Card>
        <div>
          <Card title="Academic Details" icon={GraduationCap}>
            <div className="erp-fields">
              <Field label="Class" required><select {...bind("class_name")}><ClassOptions meta={meta} /></select></Field>
              <Field label="Section" required><select {...bind("section")}>{meta.sections.map((s) => <option key={s}>{s}</option>)}</select></Field>
              <Field label="Roll Number"><input {...bind("roll_no")} placeholder="Automatic if left blank" /></Field>
              <Field label="Admission Date" required><input type="date" required {...bind("admission_date")} /></Field>
              <Field label="Admission Quota"><input {...bind("admission_quota")} placeholder="Regular, RTE, Management…" /></Field>
              <Field label="Previous School"><input {...bind("previous_school")} /></Field>
              <Field label="Previous Class"><input {...bind("previous_class")} /></Field>
              <Field label="Leaving Certificate No."><input {...bind("leaving_certificate_no")} /></Field>
              <Field label="Last Exam Passed"><input {...bind("last_exam_passed")} placeholder="e.g. Class 4, 2026" /></Field>
              <Field label="Medium"><select {...bind("medium")}><option>English</option><option>Marathi</option><option>Semi-English</option><option>Hindi</option></select></Field>
            </div>
          </Card>
          <Card title="Parent / Guardian Details" icon={Users}>
            <div className="erp-fields">
              <Field label="Father's Name"><input {...bind("father_name")} /></Field>
              <Field label="Mother's Name"><input {...bind("mother_name")} /></Field>
              <Field label="Father's Occupation"><input {...bind("father_occupation")} /></Field>
              <Field label="Mother's Occupation"><input {...bind("mother_occupation")} /></Field>
              <Field label="Father's Annual Income (₹)"><input {...bind("father_income")} /></Field>
              <Field label="Mother's Annual Income (₹)"><input {...bind("mother_income")} /></Field>
              <Field label="Father's Mobile No."><input {...bind("father_mobile")} placeholder="+91" /></Field>
              <Field label="Mother's Mobile No."><input {...bind("mother_mobile")} placeholder="+91" /></Field>
              <Field label="Primary Contact Mobile" required><input required minLength={5} {...bind("mobile")} placeholder="+91" /></Field>
              <Field label="Email Address"><input type="email" {...bind("email")} /></Field>
              <Field label="Address" wide><input {...bind("address")} /></Field>
            </div>
          </Card>
        </div>
        <Card title="Additional Information" icon={Info}>
          <div className="erp-fields">
            <Field label="Emergency Contact"><input {...bind("emergency_contact")} placeholder="+91" /></Field>
            <Field label="Medical Condition"><input {...bind("medical_condition")} placeholder="None" /></Field>
            <Field label="Remarks" wide><input {...bind("remarks")} /></Field>
          </div>
        </Card>
        <Card title="Student Bank Account Details" icon={Landmark}>
          <div className="erp-fields">
            <Field label="Account Holder Name"><input {...bind("bank_account_holder")} /></Field>
            <Field label="Account Number"><input inputMode="numeric" {...bind("bank_account_no")} /></Field>
            <Field label="Bank Name & Branch"><input {...bind("bank_name")} /></Field>
            <Field label="IFSC Code"><input maxLength={11} {...bind("bank_ifsc")} /></Field>
          </div>
        </Card>
        <Card title="Document Uploads" icon={FileText}>
          <div className="erp-docs">
            {DOCS.map(([kind, label]) => (
              <label key={kind} className="erp-upload"><Upload size={16} /><b>{label}</b><span>{files[kind] ? files[kind].name : "PDF or image"}</span>
                <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={pick(kind)} data-testid={`student-doc-${kind}-input`} /></label>
            ))}
          </div>
        </Card>
      </div>
      <div className="erp-formactions">
        <button type="button" className="erp-btn ghost" onClick={reset} data-testid="student-reset-button"><RotateCcw size={16} /> Reset</button>
        <button type="submit" className="erp-btn" disabled={saving} data-testid="student-save-button"><Save size={16} /> {saving ? "Saving…" : "Save Student"}</button>
      </div>
    </form>
  );
}

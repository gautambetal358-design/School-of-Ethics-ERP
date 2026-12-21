import { Link, useParams } from "react-router-dom";
import { Printer } from "lucide-react";
import { shortDate, useLoad } from "@/erp/api";
import { Loading, Photo, ReceiptHead } from "@/erp/ui";

const Row = ({ items }) => <div className="af-row">{items.map(([label, value, wide]) => <div key={label} className={wide ? "wide" : ""}><span>{label}</span><b>{value || "\u00a0"}</b></div>)}</div>;

// The filled admission application form, opened right after a new student is saved, to be printed and signed.
export default function AdmissionForm() {
  const { id } = useParams();
  const { data: s, error } = useLoad(`/students/${id}`);
  if (!s) return <Loading error={error} />;
  return (
    <div data-testid="erp-admission-form">
      <div className="erp-inline no-print" style={{ marginBottom: 16 }}>
        <Link className="erp-btn ghost" to={`/erp/students/${id}`} data-testid="admission-form-back">← Go to student profile</Link>
        <button className="erp-btn" onClick={() => window.print()} data-testid="admission-form-print"><Printer size={16} /> Print Application Form</button>
      </div>
      <section className="erp-adm af" data-testid="admission-form-paper">
        <ReceiptHead />
        <h3>Admission Application Form</h3>
        <div className="af-body">
        <div className="af-top">
          <div>
            <Row items={[["Admission No.", s.admission_no], ["Date of Admission", s.admission_date && shortDate(s.admission_date)]]} />
            <Row items={[["Academic Year", s.academic_year], ["Class & Division", `${s.class_name} - ${s.section}`], ["Roll No.", s.roll_no]]} />
            <Row items={[["Medium", s.medium], ["Admission Type", s.admission_quota]]} />
          </div>
          <div className="af-photo">{s.photo_file_id ? <Photo fileId={s.photo_file_id} name={s.name} size={104} /> : <span>Paste passport size photo</span>}</div>
        </div>
        <h4>Student Details</h4>
        <Row items={[["Full Name of Student", s.name, true]]} />
        <Row items={[["Date of Birth", s.dob && shortDate(s.dob)], ["Gender", s.gender], ["Blood Group", s.blood_group]]} />
        <Row items={[["Place of Birth", s.birth_place], ["Mother Tongue", s.mother_tongue], ["Nationality", s.nationality]]} />
        <Row items={[["Religion", s.religion], ["Caste", s.caste], ["Category", s.caste_category]]} />
        <Row items={[["Aadhaar No.", s.aadhaar_no], ["APAAR ID", s.apaar_id], ["PEN No.", s.pen_no]]} />
        <h4>Parent / Guardian Details</h4>
        <Row items={[["Father's Name", s.father_name], ["Occupation", s.father_occupation], ["Mobile", s.father_mobile || s.mobile]]} />
        <Row items={[["Mother's Name", s.mother_name], ["Occupation", s.mother_occupation], ["Mobile", s.mother_mobile]]} />
        <Row items={[["Contact Mobile", s.mobile], ["Email", s.email], ["Emergency Contact", s.emergency_contact]]} />
        <Row items={[["Residential Address", s.address, true]]} />
        <h4>Previous School</h4>
        <Row items={[["Previous School", s.previous_school, true]]} />
        <Row items={[["Previous Class", s.previous_class], ["Last Exam Passed", s.last_exam_passed], ["Leaving Certificate No.", s.leaving_certificate_no]]} />
        <h4>Bank and Other Details</h4>
        <Row items={[["Account Holder", s.bank_account_holder], ["Account No.", s.bank_account_no]]} />
        <Row items={[["Bank Name", s.bank_name], ["IFSC", s.bank_ifsc]]} />
        <Row items={[["Medical Condition, if any", s.medical_condition, true]]} />
        <h4>Declaration</h4>
        <p className="af-text">I declare that the information given above is true and correct to the best of my knowledge. I agree to follow the rules and regulations of the school and to pay the school fees on time.</p>
        <Row items={[["Place", ""], ["Date", ""]]} />
        </div>
        <footer className="af-sign"><span>Signature of Student</span><span>Signature of Parent / Guardian</span><span>Signature of Principal &amp; School Seal</span></footer>
      </section>
    </div>
  );
}

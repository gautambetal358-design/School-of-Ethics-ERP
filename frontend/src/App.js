import { BrowserRouter, Link, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { SignUp } from "@clerk/react";
import { BookOpen, Handshake, Star, Trophy, School, ShieldCheck, Headphones, TrendingUp, Instagram, Facebook, Globe, Mail } from "lucide-react";
import "./erp/login-page.css";
import Login from "@/erp/Login";
import Certificates, { StaffCertificate } from "@/erp/Certificates";
import IdCards from "@/erp/IdCards";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import Site from "@/pages/Site";
import SetPassword from "@/erp/SetPassword";
import { InstallButton } from "@/erp/Install";
import ErpLayout from "@/erp/ErpLayout";
import Dashboard from "@/erp/Dashboard";
import Students from "@/erp/Students";
import StudentForm from "@/erp/StudentForm";
import StudentProfile from "@/erp/StudentProfile";
import StudentFees from "@/erp/StudentFees";
import Receipt from "@/erp/Receipt";
import AdmissionForm from "@/erp/AdmissionForm";
import Payroll, { SalarySlip } from "@/erp/Payroll";
import FeeCollect from "@/erp/FeeCollect";
import Transport from "@/erp/Transport";
import Fees from "@/erp/Fees";
import Attendance from "@/erp/Attendance";
import UserControl, { UserForm } from "@/erp/Users";
import ExamHub, { ExamForm } from "@/erp/ExamHub";
import HomeworkAssignments from "@/erp/HomeworkAssignments";
import Admissions from "@/erp/Admissions";
import Staff, { StaffForm } from "@/erp/Staff";
import EnquiryDetails from "@/erp/EnquiryDetails";
import Requests from "@/erp/Requests";
import Communication from "@/erp/Communication";
import FieldWork, { GenerateEnquiry, MyProfile } from "@/erp/FieldWork";
import { FaceAttendance, NotificationsPage, TeacherHome } from "@/erp/TeacherApp";
import Register, { Modules } from "@/erp/Register";
import { AttendanceReport, IdCard, ReportCard } from "@/erp/Extras";
import { Certificate, Reports, TimetableGrid } from "@/erp/More";
import { MyAttendance } from "@/erp/StaffAttendance";
import AttendanceHub from "@/erp/AttendanceHub";
import { Promotion } from "@/erp/Promotion";
import { Administration, AdmissionReceipt, PrintDoc, Settings } from "@/erp/Admin";
import GeneralRegister from "@/erp/GeneralRegister";
import "@/erp/erp.css";
import ExamTimetable from "@/erp/ExamTimetable";

// Clerk loads only for the ERP and sign-in pages, so the public website never waits on it.
const WithAuth = () => <ClerkAuthProvider><Outlet /></ClerkAuthProvider>;

const ASSETS = "https://customer-assets-4nw71qhi.emergentagent.net/job_school-of-ethics--5xzac5iv/artifacts/";
const LOGIN_LOGO = "/school-ethics-logo.png";
const LOGIN_PHOTO = "/login-campus-hero.svg";
// Lets the Clerk form sit flat inside the login card instead of as a second card.
const flatForm = { elements: { rootBox: { width: "100%" }, cardBox: { width: "100%", maxWidth: "100%", boxShadow: "none", border: "none", background: "transparent" }, card: { boxShadow: "none", background: "transparent", padding: "8px 14px 14px" }, header: { display: "none" }, footer: { background: "transparent" } } };

const VALUES = [[ShieldCheck, "Secure & Trusted", "Platform"], [Headphones, "24×7", "Support"], [TrendingUp, "Building a", "Brighter Future"]];

const AuthPage = ({ children, title }) => (
  <div className="lg-page" style={{ "--lg-school-photo": `url("${LOGIN_PHOTO}")` }} data-testid="erp-auth-page">
    <section className="lg-visual">
      <Link to="/" className="lg-back" data-testid="auth-back-to-website">← Website</Link>
      <div className="lg-brand-lockup">
        <img src={LOGIN_LOGO} alt="School of Ethics crest" data-testid="login-logo" />
        <div className="lg-brand-copy">
          <h2>School of Ethics,<br />Kangaon</h2>
          <p>Learn • Grow • Excel</p>
        </div>
      </div>
      <div className="lg-motto">
        <h1>Together for a <em>Better Tomorrow</em></h1>
        <p>A caring school community where every child can learn, grow and build a brighter future.</p>
      </div>
      <div className="lg-feature-strip">
        {VALUES.map(([Icon, a, b]) => <div className="lg-feature" key={a}><Icon size={30} /><span>{a}<br />{b}</span></div>)}
      </div>
    </section>
    <section className="lg-auth-side">
      <div className="lg-auth-top" aria-label="School links and contact">
        <a className="lg-social" href="https://www.instagram.com/schoolofethics_kangaon/" aria-label="Instagram" target="_blank" rel="noreferrer"><Instagram /></a>
        <a className="lg-social" href="https://www.facebook.com/profile_status/61597941452131/?referrer=unified_support_home" aria-label="Facebook" target="_blank" rel="noreferrer"><Facebook /></a>
        <span className="lg-social" aria-label="School website"><Globe /></span>
        <a className="lg-contact-link" href="mailto:info@schoolofethics.in"><Mail /> info@schoolofethics.in</a>
      </div>
      <div className="lg-card">
        <div className="lg-auth-badge"><img src={LOGIN_LOGO} alt="" /></div>
        {title && <><h1 className="lg-page-title">{title}</h1><p className="lg-sub">Official school account only</p></>}
        {children}
        <InstallButton className="erp-install wide" />
      </div>
      <footer className="lg-mobile-foot">School of Ethics, Kangaon · Generation Making</footer>
    </section>
  </div>
);

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Site />} />
        <Route element={<WithAuth />}>
          <Route path="/sign-in/*" element={<AuthPage><Login /></AuthPage>} />
          <Route path="/set-password" element={<AuthPage title="Set Your Password"><SetPassword /></AuthPage>} />
          <Route path="/sign-up/*" element={<AuthPage title="Create Parent Account"><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" fallbackRedirectUrl="/erp" appearance={flatForm} /></AuthPage>} />
          <Route path="/erp" element={<ErpLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="students" element={<Students />} />
            <Route path="students/new" element={<StudentForm />} />
            <Route path="students/:id" element={<StudentProfile />} />
            <Route path="students/:id/edit" element={<StudentForm />} />
            <Route path="students/:id/fees" element={<StudentFees />} />
            <Route path="receipts/:id" element={<Receipt />} />
            <Route path="fees" element={<Fees />} />
            <Route path="payroll" element={<Payroll />} />
            <Route path="payroll/slip/:id" element={<SalarySlip />} />
            <Route path="attendance" element={<AttendanceHub />} />
            <Route path="promotion" element={<Promotion />} />
            <Route path="my-attendance" element={<MyAttendance />} />
            <Route path="staff-attendance" element={<AttendanceHub initial="staff" />} />
            <Route path="homework" element={<HomeworkAssignments />} />
            <Route path="exams" element={<ExamHub />} />
            <Route path="exams/new" element={<ExamForm />} />
            <Route path="exams/:id/edit" element={<ExamForm />} />
            <Route path="users" element={<UserControl />} />
            <Route path="users/new" element={<UserForm />} />
            <Route path="admissions" element={<Admissions />} />
            <Route path="staff" element={<Staff />} />
            <Route path="staff/new" element={<StaffForm />} />
            <Route path="home" element={<TeacherHome />} />
            <Route path="requests" element={<Requests />} />
            <Route path="field" element={<FieldWork />} />
            <Route path="enquiry" element={<GenerateEnquiry />} />
            <Route path="profile" element={<MyProfile />} />
            <Route path="communication" element={<Communication />} />
            <Route path="face-attendance" element={<FaceAttendance />} />
            <Route path="collect-fee" element={<FeeCollect />} />
            <Route path="van-tracking" element={<Transport />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="staff/:id/edit" element={<StaffForm />} />
            <Route path="admissions/:id" element={<EnquiryDetails />} />
            <Route path="modules" element={<Modules />} />
            <Route path="reports" element={<Reports />} />
            <Route path="administration" element={<Administration />} />
            <Route path="general-register" element={<GeneralRegister />} />
            <Route path="id-cards" element={<IdCards />} />
            <Route path="certificates" element={<Certificates />} />
            <Route path="staff-certificates/:id" element={<StaffCertificate />} />
            <Route path="settings" element={<Settings />} />
            <Route path="print/:key/:id" element={<PrintDoc />} />
            <Route path="students/:id/application-form" element={<AdmissionForm />} />
            <Route path="students/:id/admission-receipt" element={<AdmissionReceipt />} />
            <Route path="timetable" element={<TimetableGrid />} />
            <Route path="students/:id/certificates" element={<Certificate />} />
            <Route path="r/:key" element={<Register />} />
            <Route path="attendance/report" element={<AttendanceReport />} />
            <Route path="students/:id/id-card" element={<IdCard />} />
            <Route path="students/:id/report-card" element={<ReportCard />} />
          </Route>
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

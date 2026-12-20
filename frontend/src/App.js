import { BrowserRouter, Link, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { SignUp } from "@clerk/react";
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
import Fees from "@/erp/Fees";
import Attendance from "@/erp/Attendance";
import UserControl, { UserForm } from "@/erp/Users";
import ExamHub, { ExamForm } from "@/erp/ExamHub";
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

// Clerk loads only for the ERP and sign-in pages, so the public website never waits on it.
const WithAuth = () => <ClerkAuthProvider><Outlet /></ClerkAuthProvider>;

const ASSETS = "https://customer-assets-4nw71qhi.emergentagent.net/job_school-of-ethics--5xzac5iv/artifacts/";
const LOGIN_LOGO = `${ASSETS}f7d7fa5f2a8dae63_Screenshot%202026-03-12%20at%2011.08.05%E2%80%AFAM.png`;
const LOGIN_PHOTO = `${ASSETS}0018d6f4c340cca6_WhatsApp%20Image%202026-12-08%20at%203.48.50%20PM.jpeg`;
// Lets the Clerk form sit flat inside the login card instead of as a second card.
const flatForm = { elements: { rootBox: { width: "100%" }, cardBox: { width: "100%", maxWidth: "100%", boxShadow: "none", border: "none", background: "transparent" }, card: { boxShadow: "none", background: "transparent", padding: "8px 14px 14px" }, header: { display: "none" }, footer: { background: "transparent" } } };

const AuthPage = ({ children, title = "Login to ERP", help = true }) => (
  <div className="erp-login-page" style={{ backgroundImage: `url("${LOGIN_PHOTO}")` }} data-testid="erp-auth-page">
    <div className="erp-login-card">
      <header className="erp-login-head">
        <img src={LOGIN_LOGO} alt="" />
        <div><b>SCHOOL OF ETHICS ERP</b><span>Kangaon, Hinganghat, Maharashtra</span></div>
        <Link to="/" data-testid="auth-back-to-website">← Website</Link>
      </header>
      <div className="erp-login-body">
        <section className="erp-login-form">
          <img className="erp-login-logo" src={LOGIN_LOGO} alt="School of Ethics" data-testid="login-logo" />
          <h1>{title}</h1>
          <p>Official school account only</p>
          {children}
          <InstallButton className="erp-install wide" />
          {help && <Link to="/set-password" className="erp-login-first" data-testid="login-first-time-link"><b>First time here or forgot password?</b><span>Ask the school office to set your password, or use an OTP sent to your email</span></Link>}
        </section>
        <section className="erp-login-art" style={{ backgroundImage: `url("${LOGIN_PHOTO}")` }}>
          <h2 data-testid="login-welcome">Welcome.</h2>
          <h3>School of Ethics</h3>
          <p>Kangaon, Maharashtra · Generation Making</p>
          <small>Administration · Admissions · Fees · Academics · Exams · Staff · Communication</small>
        </section>
      </div>
    </div>
  </div>
);

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Site />} />
        <Route element={<WithAuth />}>
          <Route path="/sign-in/*" element={<AuthPage><Login /></AuthPage>} />
          <Route path="/set-password" element={<AuthPage title="Set Your Password" help={false}><SetPassword /></AuthPage>} />
          <Route path="/sign-up/*" element={<AuthPage><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" fallbackRedirectUrl="/erp" appearance={flatForm} /></AuthPage>} />
          <Route path="/erp" element={<ErpLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="students" element={<Students />} />
            <Route path="students/new" element={<StudentForm />} />
            <Route path="students/:id" element={<StudentProfile />} />
            <Route path="students/:id/edit" element={<StudentForm />} />
            <Route path="students/:id/fees" element={<StudentFees />} />
            <Route path="receipts/:id" element={<Receipt />} />
            <Route path="fees" element={<Fees />} />
            <Route path="attendance" element={<AttendanceHub />} />
            <Route path="promotion" element={<Promotion />} />
            <Route path="my-attendance" element={<MyAttendance />} />
            <Route path="staff-attendance" element={<AttendanceHub initial="staff" />} />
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

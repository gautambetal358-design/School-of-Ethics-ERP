import { BrowserRouter, Link, Navigate, Outlet, Route, Routes } from "react-router-dom";
import { SignIn, SignUp } from "@clerk/react";
import ClerkAuthProvider from "@/components/auth/ClerkAuthProvider";
import Site from "@/pages/Site";
import ErpLayout from "@/erp/ErpLayout";
import Dashboard from "@/erp/Dashboard";
import Students from "@/erp/Students";
import StudentForm from "@/erp/StudentForm";
import StudentProfile from "@/erp/StudentProfile";
import StudentFees from "@/erp/StudentFees";
import Receipt from "@/erp/Receipt";
import Fees from "@/erp/Fees";
import Attendance from "@/erp/Attendance";
import Exams from "@/erp/Exams";
import Users from "@/erp/Users";
import Admissions from "@/erp/Admissions";
import Staff from "@/erp/Staff";
import Register, { Modules } from "@/erp/Register";
import { AttendanceReport, IdCard, ReportCard } from "@/erp/Extras";
import { Certificate, Reports, TimetableGrid } from "@/erp/More";
import { Administration, AdmissionReceipt, GeneralRegister, IdCards, PrintDoc, Settings } from "@/erp/Admin";
import "@/erp/erp.css";

// Clerk loads only for the ERP and sign-in pages, so the public website never waits on it.
const WithAuth = () => <ClerkAuthProvider><Outlet /></ClerkAuthProvider>;

const AuthPage = ({ children }) => (
  <div className="erp-auth" data-testid="erp-auth-page">
    <Link to="/" className="erp-auth-back" data-testid="auth-back-to-website">← School of Ethics website</Link>
    <h1>School of Ethics ERP</h1>
    <p>Sign in with your school account to continue.</p>
    {children}
  </div>
);

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Site />} />
        <Route element={<WithAuth />}>
          <Route path="/sign-in/*" element={<AuthPage><SignIn routing="path" path="/sign-in" signUpUrl="/sign-up" withSignUp fallbackRedirectUrl="/erp" /></AuthPage>} />
          <Route path="/sign-up/*" element={<AuthPage><SignUp routing="path" path="/sign-up" signInUrl="/sign-in" fallbackRedirectUrl="/erp" /></AuthPage>} />
          <Route path="/erp" element={<ErpLayout />}>
            <Route index element={<Dashboard />} />
            <Route path="students" element={<Students />} />
            <Route path="students/new" element={<StudentForm />} />
            <Route path="students/:id" element={<StudentProfile />} />
            <Route path="students/:id/edit" element={<StudentForm />} />
            <Route path="students/:id/fees" element={<StudentFees />} />
            <Route path="receipts/:id" element={<Receipt />} />
            <Route path="fees" element={<Fees />} />
            <Route path="attendance" element={<Attendance />} />
            <Route path="exams" element={<Exams />} />
            <Route path="users" element={<Users />} />
            <Route path="admissions" element={<Admissions />} />
            <Route path="staff" element={<Staff />} />
            <Route path="modules" element={<Modules />} />
            <Route path="reports" element={<Reports />} />
            <Route path="administration" element={<Administration />} />
            <Route path="general-register" element={<GeneralRegister />} />
            <Route path="id-cards" element={<IdCards />} />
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

import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useClerk } from "@clerk/react";
import axios from "axios";
import { Eye, EyeOff, Globe, GraduationCap, Lock, LogIn, User, Users } from "lucide-react";

const TEXT = {
  en: { welcome: "Welcome Back!", sub: "Sign in to your account", mobile: "Username or Mobile Number", password: "Password", remember: "Remember Me",
    forgot: "Forgot Password?", login: "Login", busy: "Logging in…", family: "Use your registered school username or mobile number.", office: "Use the mobile number saved by the school office.", signup: "New parent? Create account", failed: "Could not log in. Please try again.", other: "मराठी" },
  mr: { welcome: "पुन्हा स्वागत आहे!", sub: "आपल्या खात्यात लॉगिन करा", mobile: "वापरकर्ता नाव किंवा मोबाईल नंबर", password: "पासवर्ड", remember: "लक्षात ठेवा",
    forgot: "पासवर्ड विसरलात?", login: "लॉगिन", busy: "लॉगिन होत आहे…", family: "शाळेत नोंदवलेले वापरकर्ता नाव किंवा मोबाईल नंबर वापरा.", office: "शाळेच्या कार्यालयाने नोंदवलेला मोबाईल नंबर वापरा.", signup: "नवीन पालक? खाते तयार करा", failed: "लॉगिन झाले नाही. पुन्हा प्रयत्न करा.", other: "English" },
};

// Mobile number + password. The server checks them and returns a one-minute sign-in ticket.
export default function Login() {
  const clerk = useClerk();
  const navigate = useNavigate();
  const [lang, setLang] = useState(window.localStorage.getItem("soe_login_lang") === "mr" ? "mr" : "en");
  const [form, setForm] = useState({ mobile: window.localStorage.getItem("soe_login_mobile") || "", password: "" });
  const [remember, setRemember] = useState(Boolean(window.localStorage.getItem("soe_login_mobile")));
  const [show, setShow] = useState(false);
  const [role, setRole] = useState("staff");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = TEXT[lang];
  const switchLang = () => { const next = lang === "en" ? "mr" : "en"; window.localStorage.setItem("soe_login_lang", next); setLang(next); };
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.post(`${process.env.REACT_APP_BACKEND_URL}/api/erp/login`, form);
      const attempt = await clerk.client.signIn.create({ strategy: "ticket", ticket: data.ticket });
      await clerk.setActive({ session: attempt.createdSessionId });
      remember ? window.localStorage.setItem("soe_login_mobile", form.mobile) : window.localStorage.removeItem("soe_login_mobile");  // only the number, never the password
      navigate("/erp", { replace: true });
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setError(typeof detail === "string" ? detail : t.failed);
      setBusy(false);
    }
  };
  return (
    <form className="lg-form" onSubmit={submit} data-testid="login-form">
      <button type="button" className="lg-lang" onClick={switchLang} data-testid="login-language-switch"><Globe size={16} /> {t.other}</button>
      <h1 data-testid="login-welcome">{lang === "en" ? "Login to School of Ethics ERP" : "School of Ethics ERP मध्ये लॉगिन करा"}</h1>
      <p className="lg-sub">{lang === "en" ? "Access your account to manage and grow" : "आपले खाते वापरून ERP व्यवस्थापित करा"}</p>
      <div className="lg-roles" role="group" aria-label="Choose account type">{[["staff", "Staff", User], ["student", "Students", GraduationCap], ["parent", "Parents", Users]].map(([key, label, Icon]) => <button type="button" key={key} className={role === key ? "on" : ""} aria-pressed={role === key} onClick={() => setRole(key)}><Icon size={19} /><span>{label}</span></button>)}</div>
            <label className="lg-input"><User size={20} /><input required inputMode="tel" autoComplete="username" aria-label={t.mobile} placeholder={t.mobile} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} data-testid="login-mobile-input" /></label>
      <label className="lg-input"><Lock size={20} /><input required type={show ? "text" : "password"} autoComplete="current-password" aria-label={t.password} placeholder={t.password} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} data-testid="login-password-input" />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"} data-testid="login-password-toggle">{show ? <Eye size={20} /> : <EyeOff size={20} />}</button></label>
      <div className="lg-row"><label><input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} data-testid="login-remember-checkbox" /> {t.remember}</label><Link to="/set-password" data-testid="login-first-time-link">{t.forgot}</Link></div>
      {error && <p className="erp-loginform-error" role="alert" data-testid="login-error">{error}</p>}
      <button className="lg-submit" disabled={busy || !clerk.loaded} data-testid="login-submit-button"><LogIn size={20} /> {busy ? t.busy : t.login}</button>
      <p className="lg-hint" data-testid="login-role-hint">{t.family} <Link to="/sign-up" data-testid="login-parent-signup">{t.signup}</Link></p>
    </form>
  );
}

import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useClerk } from "@clerk/react";
import axios from "axios";
import { Eye, EyeOff, LogIn } from "lucide-react";

// Mobile number + password. The server checks them and returns a one-minute sign-in ticket.
export default function Login() {
  const clerk = useClerk();
  const navigate = useNavigate();
  const [form, setForm] = useState({ mobile: "", password: "" });
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await axios.post(`${process.env.REACT_APP_BACKEND_URL}/api/erp/login`, form);
      const attempt = await clerk.client.signIn.create({ strategy: "ticket", ticket: data.ticket });
      await clerk.setActive({ session: attempt.createdSessionId });
      navigate("/erp", { replace: true });
    } catch (err) {
      const detail = err?.response?.data?.detail;
      setError(typeof detail === "string" ? detail : "Could not log in. Please try again.");
      setBusy(false);
    }
  };
  return (
    <form className="erp-loginform" onSubmit={submit} data-testid="login-form">
      <label><span>Mobile Number</span><input required inputMode="tel" autoComplete="username" placeholder="10-digit mobile number" value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} data-testid="login-mobile-input" /></label>
      <label><span>Password</span><div className="uc-pass"><input required type={show ? "text" : "password"} autoComplete="current-password" placeholder="Enter your password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} data-testid="login-password-input" />
        <button type="button" onClick={() => setShow(!show)} aria-label={show ? "Hide password" : "Show password"}>{show ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>
      {error && <p className="erp-loginform-error" role="alert" data-testid="login-error">{error}</p>}
      <button className="erp-btn" disabled={busy || !clerk.loaded} data-testid="login-submit-button"><LogIn size={16} /> {busy ? "Logging in…" : "Login"}</button>
      <p className="erp-loginform-note">Staff: use the mobile number saved by the school office. Parents: use the mobile number on your child’s record. <Link to="/sign-up" data-testid="login-parent-signup">New parent? Create account</Link></p>
    </form>
  );
}

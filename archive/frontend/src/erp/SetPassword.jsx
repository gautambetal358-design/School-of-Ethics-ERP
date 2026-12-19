import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useClerk } from "@clerk/react";

const message = (err) => {
  const first = err?.errors?.[0];
  if (first?.code === "form_identifier_not_found") return "No account uses this email yet. Use “Create account” below.";
  return first?.longMessage || first?.message || "Something went wrong. Please try again.";
};

// First-time sign-in and forgotten password: a one-time code is emailed, then the user chooses a password.
export default function SetPassword() {
  const clerk = useClerk();
  const navigate = useNavigate();
  const [step, setStep] = useState("email");
  const [form, setForm] = useState({ email: "", code: "", password: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const bind = (key) => ({ value: form[key], onChange: (e) => setForm({ ...form, [key]: e.target.value }) });
  const run = async (work) => { setBusy(true); setError(""); try { await work(); } catch (err) { setError(message(err)); } finally { setBusy(false); } };

  const sendCode = (e) => {
    e.preventDefault();
    run(async () => { await clerk.client.signIn.create({ strategy: "reset_password_email_code", identifier: form.email.trim() }); setStep("code"); });
  };
  const savePassword = (e) => {
    e.preventDefault();
    run(async () => {
      let result = await clerk.client.signIn.attemptFirstFactor({ strategy: "reset_password_email_code", code: form.code.trim(), password: form.password });
      if (result.status === "needs_new_password") result = await clerk.client.signIn.resetPassword({ password: form.password });
      if (result.status !== "complete") throw { errors: [{ message: "Could not finish. Please start again." }] };
      await clerk.setActive({ session: result.createdSessionId });
      navigate("/erp");
    });
  };

  return (
    <div className="erp-setpass" data-testid="set-password-page">
      {step === "email" ? (
        <form onSubmit={sendCode} data-testid="set-password-email-form">
          <p>Enter your school email. We will email you a one-time code (OTP) to set your password.</p>
          <label>Email address<input type="email" required autoFocus placeholder="Enter your email address" {...bind("email")} data-testid="set-password-email-input" /></label>
          {error && <p className="err" data-testid="set-password-error">{error}</p>}
          <button disabled={busy} data-testid="set-password-send-button">{busy ? "Sending…" : "Send OTP to my email"}</button>
        </form>
      ) : (
        <form onSubmit={savePassword} data-testid="set-password-code-form">
          <p>We emailed a code to <b>{form.email}</b>. Enter it below and choose your password.</p>
          <label>OTP from email<input required autoFocus inputMode="numeric" autoComplete="one-time-code" placeholder="6-digit code" {...bind("code")} data-testid="set-password-code-input" /></label>
          <label>New password<input type="password" required minLength={8} autoComplete="new-password" placeholder="At least 8 characters" {...bind("password")} data-testid="set-password-new-input" /></label>
          {error && <p className="err" data-testid="set-password-error">{error}</p>}
          <button disabled={busy} data-testid="set-password-save-button">{busy ? "Saving…" : "Save password and sign in"}</button>
          <button type="button" className="link" onClick={() => { setStep("email"); setError(""); }} data-testid="set-password-restart">Use a different email or resend the code</button>
        </form>
      )}
      <div className="erp-setpass-links"><Link to="/sign-in" data-testid="set-password-back-to-login">← Back to login</Link><Link to="/sign-up" data-testid="set-password-create-account">Create account</Link></div>
    </div>
  );
}

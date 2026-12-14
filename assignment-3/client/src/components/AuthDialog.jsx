import { useEffect, useState } from "react";
import { ApiError } from "../api.js";
import { useAuth } from "../context/AuthContext.jsx";
import Dialog from "./Dialog.jsx";
import Field from "./Field.jsx";

/** Log in or register, in one dialog. `notice` explains why it opened ("Log in to join a group"). */
export default function AuthDialog({ open, notice, onClose, onSuccess }) {
  const { login, register } = useAuth();
  const [mode, setMode] = useState("login");
  const [values, setValues] = useState({ username: "", displayName: "", password: "" });
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setMode("login");
      setValues({ username: "", displayName: "", password: "" });
      setErrors({});
      setFormError("");
    }
  }, [open]);

  const registering = mode === "register";
  const set = (name) => (event) => setValues((previous) => ({ ...previous, [name]: event.target.value }));

  async function handleSubmit(event) {
    event.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError("");
    try {
      if (registering) {
        await register({ username: values.username, displayName: values.displayName, password: values.password });
      } else {
        await login(values.username, values.password);
      }
      onSuccess?.(registering ? "register" : "login");
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      setErrors(error.fields ?? {});
      setFormError(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onClose={onClose} labelledBy="auth-title">
      <form className="dialog-form" onSubmit={handleSubmit}>
        <h2 id="auth-title">{registering ? "Create an account" : "Log in"}</h2>
        {notice && <p className="notice">{notice}</p>}

        <Field label="Username" error={errors.username}>
          {(aria) => (
            <input {...aria} type="text" name="username" value={values.username} onChange={set("username")} autoComplete="username"
              autoCapitalize="none" spellCheck={false} minLength={3} maxLength={20} pattern="[A-Za-z0-9_]{3,20}"
              title="3 to 20 letters, numbers or underscores" required />
          )}
        </Field>

        {registering && (
          <Field label="Your name" error={errors.displayName}>
            {(aria) => <input {...aria} type="text" name="displayName" value={values.displayName} onChange={set("displayName")} autoComplete="name" minLength={2} maxLength={30} required />}
          </Field>
        )}

        <Field label="Password" error={errors.password} hint={registering ? "At least 8 characters." : undefined}>
          {(aria) => (
            <input {...aria} type="password" name="password" value={values.password} onChange={set("password")}
              autoComplete={registering ? "new-password" : "current-password"} maxLength={72} required />
          )}
        </Field>

        {formError && <div className="message error" role="alert">{formError}</div>}

        <div className="dialog-actions">
          <button type="button" className="button-text" onClick={() => { setMode(registering ? "login" : "register"); setErrors({}); setFormError(""); }}>
            {registering ? "I already have an account" : "Create a new account"}
          </button>
          <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
          <button type="submit" className="button" disabled={busy} aria-busy={busy || undefined}>
            {busy ? "Please wait\u2026" : registering ? "Register" : "Log in"}
          </button>
        </div>
      </form>
    </Dialog>
  );
}

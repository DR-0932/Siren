import { useState, type FormEvent } from "react";
import { json, message, request, saveSession } from "../client";
import { Modal } from "./modal";

type AccountDialogProps = {
  preview: boolean;
  google: boolean;
  initialError: string;
  complete: () => Promise<void>;
  close: () => void;
};

// Keep the email and password in place when switching between account actions.
export function AccountDialog({
  preview,
  google,
  initialError,
  complete,
  close,
}: AccountDialogProps) {
  const [signup, setSignup] = useState(false);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(initialError);
  const action = signup ? "signup" : "signin";

  // Prevent duplicate submissions and keep failed attempts editable.
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (preview || busy) return;
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (!fields.name) delete fields.name;
    setBusy(true);
    setError("");
    try {
      saveSession(await request("/api/auth/" + action, json(fields)));
      await complete();
    } catch (err) {
      const reason = message(err);
      setError(
        reason === "Invalid credentials"
          ? "Check your email and password and try again."
          : reason === "Email already registered"
            ? "This email already has an account. Sign in to continue."
            : reason,
      );
    } finally {
      setBusy(false);
    }
  }

  // Hide a revealed password and clear errors from the previous action.
  function switchMode() {
    setSignup(!signup);
    setVisible(false);
    setError("");
  }

  return (
    <Modal
      id="login"
      title={signup ? "Create your account" : "Welcome back"}
      close={close}
    >
      <p className="account-caption">
        {signup
          ? "Save your resumes and tailor them for each role."
          : "Sign in to pick up where you left off."}
      </p>
      {preview && (
        <p className="preview-notice">
          Preview only. Account access is unavailable here.
        </p>
      )}
      <form
        id="accountForm"
        onSubmit={submit}
        aria-busy={busy}
        onInput={() => setError("")}
      >
        {google && !preview && (
          <>
            <a id="googleLogin" href="/api/auth/google">
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                aria-hidden="true"
                fill="none"
                strokeWidth="4.4"
              >
                <path stroke="#4285f4" d="M12 12h9.6q0 5-3.7 7.6" />
                <path stroke="#34a853" d="M18 19.5A9.6 9.6 0 0 1 3.4 16" />
                <path stroke="#fbbc05" d="M3.4 16a9.6 9.6 0 0 1 0-8" />
                <path stroke="#ea4335" d="M3.4 8A9.6 9.6 0 0 1 18.5 5" />
              </svg>
              Continue with Google
            </a>
            <div className="account-divider">or</div>
          </>
        )}
        {signup && (
          <label>
            Full name <span>(optional)</span>
            <input
              name="name"
              autoComplete="name"
              maxLength={100}
              disabled={preview}
            />
          </label>
        )}
        <label>
          Email address
          <input
            name="email"
            type="email"
            autoComplete="email"
            required
            maxLength={254}
            disabled={preview}
            autoCapitalize="none"
            spellCheck={false}
          />
        </label>
        <div className="password-field">
          <label htmlFor="accountPassword">Password</label>
          <div className="relative">
            <input
              id="accountPassword"
              name="password"
              type={visible ? "text" : "password"}
              autoComplete={signup ? "new-password" : "current-password"}
              minLength={8}
              maxLength={256}
              required
              disabled={preview}
              aria-describedby={signup ? "passwordHint" : undefined}
            />
            <button
              type="button"
              className="reveal"
              disabled={preview}
              aria-label={visible ? "Hide password" : "Show password"}
              onClick={() => setVisible(!visible)}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.6"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M2 12Q12 -3 22 12Q12 27 2 12Z" />
                <circle cx="12" cy="12" r="3" />
                {visible && <path d="M3 3L21 21" />}
              </svg>
            </button>
          </div>
          {signup && (
            <small id="passwordHint">Use at least 8 characters.</small>
          )}
        </div>
        {error && (
          <p id="accountMessage" role="alert">
            {error}
          </p>
        )}
        <button
          className="account-submit"
          disabled={preview || busy}
          value={action}
        >
          {busy
            ? signup
              ? "Creating account…"
              : "Signing in…"
            : signup
              ? "Create account"
              : "Sign in"}
        </button>
      </form>
      <p className="account-switch">
        {signup ? "Already have an account?" : "New to Folio?"}{" "}
        <button type="button" disabled={busy} onClick={switchMode}>
          {signup ? "Sign in" : "Create an account"}
        </button>
      </p>
    </Modal>
  );
}

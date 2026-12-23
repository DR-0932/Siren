"use client";
import { Modal } from "./modal";
import Link from "next/link";
import { useRef, useState, useEffect, type FormEvent } from "react";
import {
  authorized,
  initializeSession,
  json,
  message,
  openDraft,
  read,
  request,
  saveSession,
} from "../client";
import { Landing } from "./landing";
import { Builder } from "./builder";
import { Workspace } from "./workspace";

type Account = {
  admin: boolean;
  email: string;
  drafts: { id: string; createdAt: string }[];
  reminders: boolean;
};

// Refresh profile, library and consent from the authenticated owner.
async function accountDetails(): Promise<Account> {
  const { user } = await read<{ user: { email: string; role: string } }>(
    "/api/auth/me",
  );
  const [drafts, settings] = await Promise.all([
    read<Account["drafts"]>("/jobs/library"),
    read<{ enabled: boolean }>("/reminders"),
  ]);
  return {
    admin: user.role === "ADMIN",
    email: user.email,
    drafts,
    reminders: settings.enabled,
  };
}

// Revoke this tab's session even when the network is unavailable.
async function signOut() {
  try {
    await fetch(
      "/api/auth/logout",
      json({ refreshToken: sessionStorage.getItem("refresh") }),
    );
  } finally {
    for (const key of ["access", "refresh", "draftKey"])
      sessionStorage.removeItem(key);
    location.replace("/");
  }
}

// Keep profile controls and reminder preferences private to the signed-in tab.
function Profile({ account }: { account: Account }) {
  const [enabled, setEnabled] = useState(account.reminders);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const panel = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    // Dismiss the profile when navigation moves to another control.
    function outside(event: Event) {
      if (!panel.current?.contains(event.target as Node)) setExpanded(false);
    }
    document.addEventListener("click", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("click", outside);
      document.removeEventListener("focusin", outside);
    };
  }, []);
  // Update the displayed preference only after the API confirms it.
  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await authorized("/reminders", json({ enabled: !enabled }, "PUT"));
      setEnabled(!enabled);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div
      id="profile"
      ref={panel}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          setExpanded(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        id="profileButton"
        aria-label="Account"
        aria-expanded={expanded}
        aria-controls="profilePanel"
        onClick={() => setExpanded(!expanded)}
      >
        <svg className="icon" viewBox="0 0 24 24" aria-hidden>
          <circle cx="12" cy="8" r="4" />
          <path d="M4 21a8 8 0 0 1 16 0" />
        </svg>
      </button>
      <div id="profilePanel" hidden={!expanded}>
        <small>Signed in as</small>
        <strong id="profileEmail">{account.email}</strong>
        <label id="reminderLabel">
          <input
            type="checkbox"
            id="remind"
            checked={enabled}
            onChange={toggle}
            disabled={busy}
          />{" "}
          Email me a reminder in an hour
        </label>
        {error && <p role="alert">{error}</p>}
        {account.drafts.length > 0 && (
          <select
            id="library"
            aria-label="Saved resumes"
            defaultValue=""
            onChange={(e) => e.target.value && openDraft(e.target.value)}
          >
            <option value="">Open saved resume</option>
            {account.drafts.map((d) => (
              <option key={d.id} value={d.id}>
                {new Date(d.createdAt).toLocaleString()}
              </option>
            ))}
          </select>
        )}
        <button id="signout" onClick={signOut}>
          Sign out
        </button>
      </div>
    </div>
  );
}

// Share authentication and the builder between the landing page and workspace.
export function Folio({ workspace = false }: { workspace?: boolean }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [login, setLogin] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleEnabled, setGoogle] = useState(false);
  const [builder, setBuilder] = useState<"upload" | "questions" | null>(null);
  const menu = useRef<HTMLElement>(null);
  useEffect(() => {
    let active = true;
    // Restore existing sessions without issuing a second OAuth exchange.
    async function restore() {
      try {
        const providers = await request<{ google: boolean }>(
          "/api/auth/providers",
        );
        if (active) setGoogle(providers.google);
        if (await initializeSession()) {
          const details = await accountDetails();
          if (active) setAccount(details);
        }
      } catch (err) {
        if (active) {
          setError(message(err));
          setLogin(true);
        }
      } finally {
        if (active) setLoaded(true);
      }
    }
    void restore();
    return () => {
      active = false;
    };
  }, []);
  // Leave any unfinished form in place during password authentication.
  async function access(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (!fields.name) delete fields.name;
    const action =
      ((event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement)
        ?.value || "signin";
    setBusy(true);
    setError("");
    try {
      saveSession(await request("/api/auth/" + action, json(fields)));
      setAccount(await accountDetails());
      setLogin(false);
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  }
  // Close the navigation before opening a modal.
  function build() {
    menu.current?.hidePopover();
    setBuilder("upload");
  }
  return (
    <>
      <header>
        <div className="wrap row">
          <Link href="/" className="logo">
            Folio
          </Link>
          {account ? (
            <Profile account={account} />
          ) : (
            <button
              disabled={!loaded}
              id="signInLink"
              className="signIn"
              onClick={() => setLogin(true)}
            >
              Sign in <span aria-hidden>↗</span>
            </button>
          )}
          <button id="menuButton" aria-label="Menu" popoverTarget="menu">
            <i />
            <i />
            <i />
          </button>
          <nav
            ref={menu}
            popover="auto"
            id="menu"
            aria-label="Main navigation"
            onClick={() => menu.current?.hidePopover()}
          >
            <Link href="/">Home</Link>
            {account?.admin && <Link href="/admin">Admin dashboard</Link>}
            <Link href="/#features">Features</Link>
            <Link href="/#guide">How it works</Link>
            <button onClick={build}>Build a resume ↗</button>
          </nav>
        </div>
      </header>
      {workspace ? (
        <Workspace
          loaded={loaded}
          signedIn={!!account}
          login={() => setLogin(true)}
        />
      ) : (
        <Landing build={build} questions={() => setBuilder("questions")} />
      )}
      {builder && (
        <Builder
          questions={builder === "questions"}
          signedIn={!!account}
          login={() => setLogin(true)}
          close={() => setBuilder(null)}
        />
      )}
      {login && (
        <Modal
          id="login"
          title="Welcome to Folio"
          close={() => setLogin(false)}
        >
          <p className="muted">
            Sign in or create an account to save your drafts.
          </p>
          <form
            id="accountForm"
            className="grid grid-cols-2 gap-3"
            onSubmit={access}
          >
            <input
              name="name"
              placeholder="Name for signup"
              aria-label="Name for signup"
              autoComplete="name"
              maxLength={100}
            />
            <input
              name="email"
              placeholder="Email"
              aria-label="Email"
              type="email"
              required
              autoComplete="email"
              maxLength={254}
            />
            <input
              name="password"
              placeholder="Password"
              aria-label="Password"
              type="password"
              minLength={8}
              maxLength={256}
              required
              autoComplete="current-password"
            />
            <button className="black" value="signin" disabled={busy}>
              Sign in
            </button>
            <button value="signup" disabled={busy}>
              Create account
            </button>
            {googleEnabled && (
              <a
                className="text-center"
                href="/api/auth/google"
                id="googleLogin"
              >
                Continue with Google
              </a>
            )}
          </form>
          <span id="accountMessage" role="alert">
            {error}
          </span>
        </Modal>
      )}
    </>
  );
}

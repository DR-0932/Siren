import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { authorized, json, message, read } from "../client";
import { DraftTools } from "./draft-tools";
import {
  Changes,
  Preview,
  Scores,
  Summary,
  type DraftDocument,
  type Edit,
  type Review,
} from "./review";

type Ready = {
  status: "ready" | "failed";
  title: string;
  document: DraftDocument;
  version: number;
  review: Review;
  inlineChanges?: Edit[];
  note: string;
  error: string;
  execution: {
    steps: string[];
    deepseek: {
      purpose: string;
      seconds?: number;
      model: string;
      id: string;
    }[];
  };
};
type Locked = {
  status: "locked";
  name: string;
  price: string;
  checkout?: string;
};
type Job =
  | Ready
  | Locked
  | { status: "processing"; stage: string }
  | { status: "queued"; stage: string }
  | { status: "failed"; error: string };
type View = "review" | "scores" | "changes" | "resume";

// Render a placeholder from the limited free-account response only.
function Paywall({ job }: { job: Locked }) {
  return (
    <article id="locked">
      <h2>{job.name}</h2>
      <div className="sample-lines" aria-hidden />
      <section>
        <strong>Resume locked</strong>
        <p>Unlock your draft for ₹{job.price} and create up to 3 resumes.</p>
        {job.checkout?.startsWith("https://") && (
          <a href={job.checkout} className="black">
            Upgrade
          </a>
        )}
        <button onClick={() => location.reload()}>Check payment status</button>
      </section>
    </article>
  );
}

// Poll only while a submission or revision needs a result.
export function Workspace({
  signedIn,
  loaded,
  login,
}: {
  signedIn: boolean;
  loaded: boolean;
  login: () => void;
}) {
  const [job, setJob] = useState<Ready | Locked>();
  const [stage, setStage] = useState("Joining the queue");
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("review");
  const [history, setHistory] = useState<string[]>([]);
  const [log, setLog] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    if (!signedIn) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    // Cancel stale work on navigation and retain the last complete draft during edits.
    async function poll() {
      try {
        const current = await read<Job>("/jobs/current", {
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if (current.status === "queued" || current.status === "processing") {
          setStage(current.stage);
          timer = setTimeout(poll, 1500);
          return;
        }
        if (current.status === "locked") {
          setJob(current);
          setBusy(false);
          return;
        }
        if (!("document" in current)) throw new Error(current.error);
        setJob(current);
        setView(current.version > 1 ? "changes" : "review");
        const note = current.error || current.note;
        if (note) setHistory((items) => [...items, note]);
        setError(current.error || "");
        setBusy(false);
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(message(err));
          setBusy(false);
        }
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [signedIn, refresh]);
  // Re-enable the review pane when returning from the mobile document tab.
  useEffect(() => {
    const wide = matchMedia("(min-width:1020px)");
    function resize() {
      if (wide.matches)
        setView((previous) => (previous === "resume" ? "review" : previous));
    }
    wide.addEventListener("change", resize);
    return () => wide.removeEventListener("change", resize);
  }, []);
  // Start a revision against the current handle and resume polling.
  async function revise(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const instruction = String(new FormData(form).get("message")).trim();
    if (!instruction || busy) return;
    setBusy(true);
    setStage("Submitting changes");
    setError("");
    try {
      await authorized("/jobs/revise", json({ message: instruction }));
      form.reset();
      setHistory((items) => [...items, "You: " + instruction]);
      setRefresh((value) => value + 1);
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }
  // Download only the artifacts authorized for the active account.
  async function download(kind: "json" | "pdf") {
    try {
      const blob = await (await authorized("/jobs/download/" + kind)).blob();
      const anchor = document.createElement("a");
      anchor.href = URL.createObjectURL(blob);
      anchor.download = "resume." + kind;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(anchor.href), 30000);
    } catch (err) {
      setError(message(err));
    }
  }
  if (loaded && !signedIn)
    return (
      <main id="failed">
        <h2>Sign in to see your drafts</h2>
        <button className="black" onClick={login}>
          Sign in
        </button>
      </main>
    );
  if (!job && error)
    return (
      <main id="failed">
        <h2>Couldn’t open this draft</h2>
        <p role="alert">{error}</p>
        <Link href="/">Return to builder</Link>
      </main>
    );
  if (!job)
    return (
      <main id="waiting" role="status">
        <div className="loading">
          <i />
          <i />
          <i />
          <i />
        </div>
        <h2>{stage}</h2>
      </main>
    );
  if (job.status === "locked")
    return (
      <main id="workspace">
        <Paywall job={job} />
      </main>
    );
  return (
    <main id="workspace">
      <div className="desk">
        <div className="meta flex flex-wrap items-center justify-between gap-2">
          <span className="draft-heading">
            {job.title || "Resume"} / Version {job.version}
          </span>
          <button id="history" disabled={busy} onClick={() => setLog(true)}>
            Manage & history
          </button>
          <div className="flex items-center gap-4">
            <button
              id="report"
              disabled={busy}
              onClick={() => download("json")}
            >
              JSON ↓
            </button>
            <button
              id="download"
              disabled={busy}
              className="black no-underline"
              onClick={() => download("pdf")}
            >
              Download PDF ↓
            </button>
          </div>
        </div>
        <div className="workspace-grid" data-view={view}>
          <aside className="insights" aria-label="Resume analysis">
            <div className="switcher">
              {(["review", "scores", "changes", "resume"] as const).map(
                (tab) => (
                  <button
                    key={tab}
                    data-view={tab}
                    aria-pressed={tab === view}
                    onClick={() => setView(tab)}
                  >
                    {tab.charAt(0).toUpperCase() + tab.slice(1)}
                    {tab === "changes" ? " " + job.review.changes.length : ""}
                  </button>
                ),
              )}
            </div>
            <div className="review-body" key={job.version}>
              {view === "scores" ? (
                <Scores review={job.review} />
              ) : view === "changes" ? (
                <Changes changes={job.review.changes} />
              ) : (
                <Summary review={job.review} />
              )}
            </div>
          </aside>
          <div className="document">
            <Preview
              key={job.version}
              document={job.document}
              edits={job.inlineChanges ?? []}
            />
            <details id="receipt">
              <summary>Agent activity</summary>
              <pre>
                {[
                  job.execution.steps.join(" → "),
                  ...job.execution.deepseek.map((call) =>
                    [
                      call.purpose,
                      call.seconds != null ? call.seconds + "s" : null,
                      call.model,
                      call.id,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ),
                ].join("\n")}
              </pre>
            </details>
          </div>
        </div>
      </div>
      <div className="dock">
        <form id="chat" onSubmit={revise}>
          <div id="note" role="status">
            {busy ? stage : error}
          </div>
          <div className="composer">
            <input
              enterKeyHint="send"
              name="message"
              autoComplete="off"
              required
              maxLength={1500}
              placeholder="Ask for a change to your resume…"
              aria-label="Request a revision"
              readOnly={busy}
            />
            <button
              disabled={busy}
              className="black"
              aria-label="Send revision"
            >
              →
            </button>
          </div>
        </form>
      </div>
      {log && (
        <DraftTools
          title={job.title || "Resume"}
          version={job.version}
          history={history}
          close={() => setLog(false)}
        />
      )}
    </main>
  );
}

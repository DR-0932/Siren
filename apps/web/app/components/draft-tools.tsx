import { useEffect, useRef, useState } from "react";
import { authorized, json, message, openDraft, read } from "../client";
import { Modal } from "./modal";

type Version = { id: string; version: number; savedAt: string };
type Action = "delete" | "duplicate" | Version;

type Props = {
  title: string;
  version: number;
  history: string[];
  close: () => void;
};

// Show saved versions separately from the current tab's conversation.
export function DraftTools({ title, version, history, close }: Props) {
  const [versions, setVersions] = useState<Version[]>();
  const [name, setName] = useState(title);
  const [action, setAction] = useState<Action>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const copyKey = useRef("");

  useEffect(() => {
    const controller = new AbortController();
    read<Version[]>("/jobs/versions", { signal: controller.signal })
      .then(setVersions)
      .catch((err) => {
        if (!controller.signal.aborted) setError(message(err));
      });
    return () => controller.abort();
  }, []);

  // Keep the idempotency key stable when retrying a copy after a network error.
  async function save() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (action === "duplicate") {
        copyKey.current ||= crypto.randomUUID();
        const result = await read<{ token: string }>("/jobs/duplicate", {
          method: "POST",
          headers: { "Idempotency-Key": copyKey.current },
        });
        openDraft(result.token);
        return;
      }
      if (action === "delete") {
        await authorized("/jobs/draft", { method: "DELETE" });
        sessionStorage.removeItem("draftKey");
        location.replace("/");
        return;
      }
      if (action) {
        await authorized(
          "/jobs/restore",
          json({ versionId: action.id, currentVersion: version }),
        );
      } else {
        await authorized("/jobs/title", json({ title: name.trim() }, "PATCH"));
      }
      location.reload();
    } catch (err) {
      setError(message(err));
      setBusy(false);
    }
  }

  return (
    <Modal
      id="draftTools"
      title={
        action === "delete"
          ? "Delete resume?"
          : action === "duplicate"
            ? "Duplicate resume?"
            : action
              ? "Restore version " + action.version + "?"
              : "Manage resume"
      }
      close={close}
    >
      {action ? (
        <>
          <p>
            {action === "delete"
              ? "This removes the resume, its files and all saved versions. Used credits won’t be returned."
              : action === "duplicate"
                ? "Create a separate, editable copy without its history. This uses one resume credit on limited plans."
                : "Your current version will stay in history. The restored copy will become version " +
                  (version + 1) +
                  "."}
          </p>
          <div className="flex items-center justify-end gap-4">
            <button
              disabled={busy}
              onClick={() => {
                setAction(undefined);
                setError("");
              }}
            >
              Cancel
            </button>
            <button
              id="confirmDraft"
              className="black"
              disabled={busy}
              onClick={save}
            >
              {busy
                ? "Working…"
                : action === "delete"
                  ? "Delete permanently"
                  : action === "duplicate"
                    ? "Create copy"
                    : "Restore version"}
            </button>
          </div>
        </>
      ) : (
        <>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <label htmlFor="draftTitle">Resume name</label>
            <div className="flex gap-2">
              <input
                id="draftTitle"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                required
              />
              <button
                className="black"
                disabled={busy || !name.trim() || name.trim() === title}
              >
                Save
              </button>
            </div>
          </form>
          <h3>Version history</h3>
          <div className="version-row">
            <strong>Version {version}</strong>
            <span>Current</span>
          </div>
          {!versions && !error && <p role="status">Loading versions…</p>}
          {versions?.length === 0 && (
            <p>Previous versions appear here after your first edit.</p>
          )}
          {versions?.map((item) => (
            <div key={item.id} className="version-row">
              <div>
                Version {item.version}
                <small>{new Date(item.savedAt).toLocaleString()}</small>
              </div>
              <button disabled={busy} onClick={() => setAction(item)}>
                Restore
              </button>
            </div>
          ))}
          {history.length > 0 && (
            <details>
              <summary>Messages in this tab</summary>
              <div id="messages">
                {history.map((item, i) => (
                  <p key={i}>{item}</p>
                ))}
              </div>
            </details>
          )}
          <div className="version-row">
            <button disabled={busy} onClick={() => setAction("duplicate")}>
              Duplicate resume
            </button>
            <button
              className="remove-draft"
              disabled={busy}
              onClick={() => setAction("delete")}
            >
              Delete resume
            </button>
          </div>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </Modal>
  );
}

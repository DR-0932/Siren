import { useState, useRef, type FormEvent } from "react";
import { message, openDraft, read } from "../client";
import { Modal } from "./modal";

const labels = { resume: "Resume", jd: "Job description" };
type Source = keyof typeof labels;
type Editor = Source | "questions";
const fields = [
  ["name", "Full name"],
  ["contact", "Contact details for your resume"],
  ["role", "What role are you looking for?"],
  ["skills", "Which skills do you use?"],
  ["experience", "What work or internships have you done?"],
  ["projects", "What have you built?"],
  ["education", "Education and certifications"],
] as const;

// Combine only the questionnaire sections supplied by the candidate.
function assemble(values: Record<string, string>) {
  if (
    !["skills", "experience", "projects", "education"].some(
      (key) => values[key],
    )
  )
    throw new Error("Add a skill, experience, project or education detail.");
  return [
    values.name,
    values.contact,
    ...fields
      .slice(2)
      .map(
        ([key]) =>
          values[key] &&
          (key === "role"
            ? "Objective"
            : key[0]!.toUpperCase() + key.slice(1)) +
            "\n" +
            values[key],
      ),
  ]
    .filter(Boolean)
    .join("\n");
}

// Keep independent uploads, pasted text and questionnaire data in React state.
export function Builder({
  questions,
  signedIn,
  login,
  close,
}: {
  questions: boolean;
  signedIn: boolean;
  login: () => void;
  close: () => void;
}) {
  const [sources, setSources] = useState<
    Partial<Record<Source, string | File>>
  >({});
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [editor, setEditor] = useState<Editor | null>(
    questions ? "questions" : null,
  );
  const [error, setError] = useState("");
  const [editError, setEditError] = useState("");
  const [busy, setBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [phone, setPhone] = useState(false);
  const [drag, setDrag] = useState<Source | null>(null);
  const key = useRef("");
  // Invalidate the submission key whenever a source changes.
  function update(name: Source, value?: string | File) {
    key.current = "";
    setSources({ ...sources, [name]: value });
    if (name === "resume") setAnswers({});
    setError("");
  }
  // Validate dropped files as well as files selected in the browser.
  function upload(name: Source, file?: File) {
    if (!file) return;
    if (
      !/\.(txt|pdf|docx)$/i.test(file.name) ||
      !file.size ||
      file.size > 20 * 1024 * 1024
    ) {
      setError("Use a PDF, DOCX or TXT file up to 20 MiB.");
      return;
    }
    update(name, file);
  }
  // Preserve earlier answers until the user explicitly saves an edit.
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(
      Array.from(new FormData(event.currentTarget), ([k, v]) => [
        k,
        String(v).trim(),
      ]),
    );
    try {
      if (editor === "questions") {
        update("resume", assemble(values));
        setAnswers(values);
      } else if (editor && values[editor]) update(editor, values[editor]);
      else throw new Error("Enter some text before saving.");
      setEditor(null);
      setEditError("");
    } catch (err) {
      setEditError(message(err));
    }
  }
  // Submit the multipart request only after login, preserving the entered data.
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sources.resume && !sources.jd)
      return setError("Add a resume, job description or questionnaire first.");
    if (!signedIn) return login();
    const form = new FormData(event.currentTarget);
    for (const name of Object.keys(labels) as Source[]) {
      const source = sources[name];
      if (source)
        form.set(
          typeof source === "string"
            ? name
            : name === "resume"
              ? "file"
              : "jd_file",
          source,
        );
    }
    setBusy(true);
    setError("");
    key.current ||= crypto.randomUUID();
    try {
      const job = await read<{ token: string }>("/jobs", {
        method: "POST",
        headers: { "Idempotency-Key": key.current },
        body: form,
      });
      openDraft(job.token);
    } catch (err) {
      setError(message(err));
      setBusy(false);
      key.current = "";
    }
  }
  return (
    <>
      <Modal id="build" title="Build your resume" close={close}>
        <form id="builder" onSubmit={submit}>
          <p className="muted">
            Add one or both. A paid plan unlocks your finished resume.
          </p>
          {(Object.keys(labels) as Source[]).map((name) => {
            const source = sources[name];
            const fromQuestions =
              name === "resume" && Object.keys(answers).length > 0;
            return (
              <div
                className={"source" + (drag === name ? " drag" : "")}
                key={name}
                id={name}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDrag(name);
                }}
                onDragLeave={() => setDrag(null)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDrag(null);
                  upload(name, e.dataTransfer.files[0]);
                }}
              >
                <div>
                  <strong>{labels[name]}</strong>
                  <p>
                    {!source
                      ? "PDF, DOCX, TXT or "
                      : typeof source === "string"
                        ? fromQuestions
                          ? "Questionnaire saved · "
                          : "Text saved · "
                        : source.name}
                    {(!source || typeof source === "string") && (
                      <button
                        className="link"
                        type="button"
                        onClick={() =>
                          setEditor(fromQuestions ? "questions" : name)
                        }
                      >
                        {source ? "Edit" : "paste text"}
                      </button>
                    )}
                  </p>
                </div>
                {source ? (
                  <button
                    type="button"
                    className="pick"
                    onClick={() => update(name)}
                  >
                    Remove
                  </button>
                ) : (
                  <label className="pick cursor-pointer focus-within:outline-2">
                    Upload
                    <input
                      className="sr-only"
                      type="file"
                      aria-label={"Upload " + labels[name]}
                      accept=".pdf,.docx,.txt"
                      onChange={(e) => {
                        upload(name, e.target.files?.[0]);
                        e.target.value = "";
                      }}
                    />
                  </label>
                )}
              </div>
            );
          })}
          <div className="question">
            No resume yet?{" "}
            <button
              type="button"
              id="ask"
              className="link"
              onClick={() => setEditor("questions")}
            >
              Fill out a questionnaire
            </button>
          </div>
          <details id="updates">
            <summary>
              Career updates <span>Optional</span>
            </summary>
            <label className="check">
              <input
                type="checkbox"
                name="consent"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
              />
              Save my contact details for career tips and follow-ups.
            </label>
            <fieldset
              disabled={!consent}
              onInvalid={(e) =>
                (e.currentTarget.closest("details")!.open = true)
              }
            >
              <label>
                Contact me by
                <select
                  name="channel"
                  onChange={(e) => setPhone(e.target.value === "whatsapp")}
                >
                  <option value="email">Email</option>
                  <option value="whatsapp">WhatsApp</option>
                </select>
              </label>
              <label>
                Send me
                <select name="topic">
                  <option value="roadmap">A learning roadmap</option>
                  <option value="jobs">Job search tips</option>
                  <option value="guidance">Career guidance</option>
                </select>
              </label>
              <label>
                {phone ? "WhatsApp number with country code" : "Email address"}
                <input
                  key={String(phone)}
                  type={phone ? "tel" : "email"}
                  required
                  name="contact"
                  maxLength={254}
                />
              </label>
            </fieldset>
          </details>
          <p role="alert" className="error">
            {error}
          </p>
          <button className="black primary" disabled={busy}>
            {busy ? "Submitting…" : "Create my resume →"}
          </button>
          <small>
            DeepSeek reviews your inputs. A job description alone creates a
            draft with blanks for your details.
          </small>
        </form>
      </Modal>
      {editor && (
        <Modal
          id="editor"
          title={
            editor === "questions" ? "Tell us about yourself" : labels[editor]
          }
          close={() => {
            setEditor(null);
            setEditError("");
          }}
        >
          <form id="editForm" onSubmit={save}>
            <div id="fields">
              {editor === "questions" ? (
                <>
                  {sources.resume && !Object.keys(answers).length && (
                    <p>
                      Saving these answers replaces the current resume input.
                    </p>
                  )}
                  {fields.map(([name, label], index) => (
                    <label key={name}>
                      {label}
                      {index < 3 ? (
                        <input
                          name={name}
                          maxLength={4000}
                          defaultValue={answers[name]}
                        />
                      ) : (
                        <textarea
                          name={name}
                          rows={3}
                          maxLength={4000}
                          defaultValue={answers[name]}
                        />
                      )}
                    </label>
                  ))}
                </>
              ) : (
                <label>
                  Paste your {labels[editor].toLowerCase()}
                  <textarea
                    name={editor}
                    rows={10}
                    maxLength={editor === "resume" ? 50000 : 20000}
                    defaultValue={String(sources[editor] ?? "")}
                  />
                </label>
              )}
            </div>
            <p className="error" role="alert">
              {editError}
            </p>
            <button className="black primary">Save details →</button>
          </form>
        </Modal>
      )}
    </>
  );
}

import { Resources, type Topics } from "./learning/resources";
import { ResumeText, type TextRun } from "./resume-text";
import { useState, type ReactNode } from "react";

type Side = "before" | "after";
type Change = {
  title: string;
  kind: string;
  before: string[];
  after: string[];
  spans?: Record<Side, { changed: boolean; text: string }[]>;
};
export type Review = {
  resources?: Topics;
  subject: string;
  skills: string[];
  sections: { section: string; score: number }[];
  changes: Change[];
  fit?: { verdict: string; gaps: string[] };
  alignment?: {
    score: number | null;
    matched: string[];
    missing: string[];
    experience: {
      required_years: number | null;
      reported_years: number | null;
    };
  };
};
export type DraftDocument = {
  header: string[];
  headerRuns?: TextRun[][];
  is_name: boolean;
  sections: {
    title: string;
    titleRuns?: TextRun[];
    rows: {
      kind: string;
      label: string;
      right: string;
      text: string;
      runs?: Partial<Record<"text" | "right" | "label", TextRun[]>>;
    }[];
  }[];
};
export type Edit = { start: number; end: number; previous: string[] };

// Flatten rows in exactly the same order as the agent's comparison anchors.
export function Preview({
  document: doc,
  edits,
}: {
  document: DraftDocument;
  edits: Edit[];
}) {
  const [show, setShow] = useState(false);
  const lines: ReactNode[] = [];
  // Place deleted text before its replacement or after the final line.
  function previous(index: number) {
    if (show)
      for (const edit of edits)
        if (edit.start === index)
          for (const line of edit.previous)
            lines.push(
              <del key={"old" + lines.length} className="previous-line">
                {line}
              </del>,
            );
  }
  let index = 0;
  // Keep headings and bullet styles when adding the revision highlight.
  function line(Tag: "h2" | "h3" | "p", content: ReactNode, kind = "") {
    previous(index);
    const changed =
      show && edits.some((edit) => edit.start <= index && index < edit.end);
    lines.push(
      <Tag key={index} className={kind + (changed ? " updated-line" : "")}>
        {content}
      </Tag>,
    );
    index++;
  }
  doc.header.forEach((text, i) => {
    const content = <ResumeText text={text} runs={doc.headerRuns?.[i]} />;
    if (i === 0 && doc.is_name) line("h2", content);
    else line("p", content, "contact");
  });
  for (const section of doc.sections) {
    if (section.title)
      line("h3", <ResumeText text={section.title} runs={section.titleRuns} />);
    for (const row of section.rows)
      line(
        "p",
        <>
          {row.right && (
            <span>
              <ResumeText text={row.right} runs={row.runs?.right} />
            </span>
          )}
          {row.label && (
            <b>
              <ResumeText text={row.label} runs={row.runs?.label} />:{" "}
            </b>
          )}
          <ResumeText text={row.text} runs={row.runs?.text} />
        </>,
        row.kind,
      );
  }
  previous(index);
  return (
    <>
      {edits.length > 0 && (
        <button
          id="showChanges"
          aria-pressed={show}
          onClick={() => setShow(!show)}
        >
          {show ? "Hide" : "Show"} changes
        </button>
      )}
      <article
        id="paper"
        className={show ? "comparing" : ""}
        aria-label="Resume preview"
      >
        {lines}
      </article>
    </>
  );
}

// Display before and after lines together, highlighting only changed words.
function Pair({ change, index }: { change: Change; index: number }) {
  return (
    <div className="line-pair">
      {(["before", "after"] as const).map((side) => {
        if (change[side][index] === undefined) return null;
        const Mark = side === "before" ? "del" : "ins";
        return (
          <div className={side} key={side}>
            <strong>{side === "before" ? "− Before" : "+ After"}</strong>
            {change.spans
              ? change.spans[side].map((part, i) =>
                  part.changed ? <Mark key={i}>{part.text}</Mark> : part.text,
                )
              : change[side][index]}
          </div>
        );
      })}
    </div>
  );
}

// Group moves and edits under a single heading for each affected section.
export function Changes({ changes }: { changes: Change[] }) {
  const [selected, setSelected] = useState("");
  const titles = [...new Set(changes.map((change) => change.title))];
  return (
    <section id="changes">
      {!titles.length && <p>No text or order changes.</p>}
      {titles.length > 1 && (
        <select
          id="changeSection"
          aria-label="Filter changes by section"
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
        >
          <option value="">All changed sections</option>
          {titles.map((title) => (
            <option key={title}>{title}</option>
          ))}
        </select>
      )}
      {titles
        .filter((t) => !selected || t === selected)
        .map((title) => (
          <section className="diff" key={title}>
            <h3>{title}</h3>
            {changes
              .filter((change) => change.title === title)
              .map((change, i) => (
                <div key={i}>
                  {change.kind === "Reordered" && <small>Reordered</small>}
                  {Array.from(
                    {
                      length: Math.max(
                        change.before.length,
                        change.after.length,
                      ),
                    },
                    (_, index) =>
                      change.before[index] !== change.after[index] && (
                        <Pair key={index} change={change} index={index} />
                      ),
                  )}
                </div>
              ))}
          </section>
        ))}
    </section>
  );
}

// Rank sections without mutating the server response.
export function Scores({ review }: { review: Review }) {
  return (
    <section className="score-card">
      <h3>Section scores</h3>
      {[...review.sections]
        .sort((a, b) => b.score - a.score)
        .map((item, i) => (
          <div className="finding" key={i}>
            <div className="row">
              <b>{item.section}</b>
              <span>{item.score} / 100</span>
            </div>
            <div className="bar">
              <div style={{ width: item.score + "%" }} />
            </div>
          </div>
        ))}
    </section>
  );
}

// Only compare qualifications when both a resume and a job were supplied.
export function Summary({ review }: { review: Review }) {
  const match = review.alignment;
  if (!match)
    return (
      <section id="review">
        <h3>{review.subject === "jd_draft" ? "Document" : "Skills"}</h3>
        <p>
          {review.subject === "jd_draft"
            ? "Job description draft"
            : review.skills.join(", ") || "None detected"}
        </p>
        <Scores review={review} />
        <Resources topics={review.resources} />
      </section>
    );
  const exp = match.experience;
  return (
    <section id="review">
      <section className="role-fit" aria-label="Role fit">
        <div className="fit-heading">
          <h3>Role fit</h3>
          {review.fit && <span>{review.fit.verdict}</span>}
        </div>
        {match.score != null && (
          <div>
            <div className="fit-heading">
              <span>Alignment</span>
              <strong>{match.score}%</strong>
            </div>
            <div className="fit-track" aria-hidden="true">
              <div style={{ width: match.score + "%" }} />
            </div>
          </div>
        )}
        {match.missing.length + match.matched.length === 0 ? (
          <p>No skills detected in the job description.</p>
        ) : (
          (["missing", "matched"] as const).map((group) => (
            <div key={group}>
              <h4>
                {group === "missing" ? "Missing skills" : "Matched skills"}{" "}
                <span>{match[group].length}</span>
              </h4>
              {match[group].length > 0 ? (
                <ul className={`fit-skills ${group}`}>
                  {match[group].map((skill) => (
                    <li key={skill}>{skill}</li>
                  ))}
                </ul>
              ) : (
                <p>None</p>
              )}
            </div>
          ))
        )}
        {exp.required_years != null && (
          <div>
            <h4>Experience</h4>
            <p>
              {exp.reported_years == null
                ? "Not specified"
                : exp.reported_years + " years listed"}{" "}
              · {exp.required_years} years required
            </p>
          </div>
        )}
        {!!review.fit?.gaps.length && (
          <div className="fit-gaps">
            <h4>Other gaps</h4>
            <ul>
              {review.fit.gaps.map((gap, index) => (
                <li key={index}>{gap}</li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <Resources topics={review.resources} />
    </section>
  );
}

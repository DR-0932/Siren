import { useResourcePreferences } from "./preferences";
import catalog from "./catalog.json";
import styles from "./resources.module.css";

const groups = [
  ["missing", "Learn for this role"],
  ["topics", "Job description topics"],
  ["matched", "Prepare for interviews"],
  ["additional", "Refresh your skills"],
] as const;

export type Topics = Partial<Record<(typeof groups)[number][0], string[]>>;

// Only render links from the local catalog, never URLs supplied by a draft.
function supported(skill: string): skill is keyof typeof catalog {
  return Object.prototype.hasOwnProperty.call(catalog, skill);
}

// Keep job gaps first and omit groups without curated links.
export function Resources({ topics }: { topics?: Topics }) {
  const { expanded, setExpanded } = useResourcePreferences();
  const available = groups
    .map(([key, title]) => ({
      key,
      title,
      skills: topics?.[key]?.filter(supported) ?? [],
    }))
    .filter(({ skills }) => skills.length);

  if (!available.length) return null;

  return (
    <section className={styles.panel} aria-label="Learning resources">
      <h3>Learning resources</h3>
      <label className={styles.preference}>
        <input
          type="checkbox"
          checked={expanded}
          onChange={(event) => setExpanded(event.target.checked)}
        />
        Show links by default
      </label>
      {available.map(({ key, title, skills }) => (
        <div key={key}>
          <h4>{title}</h4>
          {key === "missing" && (
            <p>
              Listed in the job description but absent from your original
              resume.
            </p>
          )}
          {skills.map((skill) => (
            <details key={skill + String(expanded)} open={expanded}>
              <summary>{skill}</summary>
              <div className={styles.links}>
                {Object.entries(catalog[skill]).map(([label, url]) => (
                  <a
                    key={label}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={skill + " " + label + " (opens in a new tab)"}
                  >
                    {label} ↗
                  </a>
                ))}
              </div>
            </details>
          ))}
        </div>
      ))}
    </section>
  );
}

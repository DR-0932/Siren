import { Activity, type Day } from "./activity";
import styles from "./admin.module.css";

export type Metrics = {
  updated: string;
  users: number;
  paid: number;
  recentLogins: number;
  plans: Record<string, number>;
  jobs: Record<
    | "generated"
    | "unclaimed"
    | "claimed"
    | "unknown"
    | "submissions"
    | "queued"
    | "processing"
    | "failed",
    number
  >;
  daily: Day[];
};

// Keep the count alongside each bar so color and scale are optional.
function Breakdown({
  title,
  rows,
}: {
  title: string;
  rows: Record<string, number>;
}) {
  const max = Math.max(1, ...Object.values(rows));
  return (
    <section className={styles.panel}>
      <h2>{title}</h2>
      {Object.entries(rows).map(([label, value]) => (
        <div className={styles.row} key={label}>
          <span>{label}</span>
          <i>
            <b style={{ width: (value / max) * 100 + "%" }} />
          </i>
          <strong>{value.toLocaleString()}</strong>
        </div>
      ))}
    </section>
  );
}

// Separate current account and backlog counts from historical usage.
export function Overview({ data }: { data: Metrics }) {
  const { users, paid, plans, jobs, recentLogins, daily } = data;
  const cards = [
    ["Resumes generated", jobs.generated, "All time, including deletions"],
    ["Unclaimed resumes", jobs.unclaimed, "Saved without a PDF claim"],
    [
      "Paid-plan users",
      paid,
      users
        ? ((100 * paid) / users).toFixed(1) + "% of active accounts"
        : "No active accounts",
    ],
    [
      "Active accounts",
      users,
      recentLogins.toLocaleString() + " signed in within 30 days",
    ],
  ] as const;
  return (
    <>
      <div className={styles.cards}>
        {cards.map(([title, value, note]) => (
          <section className={styles.panel} key={title}>
            {title}
            <strong>{value.toLocaleString()}</strong>
            <small>{note}</small>
          </section>
        ))}
      </div>
      <Activity daily={daily} />
      <div className={styles.grid}>
        <Breakdown
          title="Plan mix"
          rows={{
            Free: plans.FREE ?? 0,
            "Tier 1": plans.TIER_1 ?? 0,
            "Tier 2": plans.TIER_2 ?? 0,
            "Tier 3": plans.TIER_3 ?? 0,
            Tester: plans.TESTER ?? 0,
          }}
        />
        <Breakdown
          title="Job activity"
          rows={{
            Submitted: jobs.submissions,
            Queued: jobs.queued,
            Processing: jobs.processing,
            Failed: jobs.failed,
            "PDF claimed": jobs.claimed,
          }}
        />
      </div>
      <p className={styles.notes}>
        Paid plans reflect assigned tiers 1–3. Payment receipts are unavailable.
        A claim counts the first authorized PDF request with a stored file.{" "}
        {jobs.unknown.toLocaleString()} saved resumes have unknown download
        history and are excluded from unclaimed totals. Older copies may count
        as generations.
      </p>
    </>
  );
}

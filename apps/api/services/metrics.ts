import type { PrismaClient } from "@repo/db";

// Read one consistent snapshot and leave all personal data in PostgreSQL.
export async function loadMetrics(db: PrismaClient) {
  const now = new Date();
  const since = new Date(now.getTime() - 30 * 86400000);
  const [tiers, recentLogins, [jobs], daily] = await db.$transaction(
    [
      db.user.groupBy({
        by: ["tier"],
        where: { status: "ACTIVE", deletedAt: null },
        _count: true,
      }),
      db.user.count({
        where: {
          status: "ACTIVE",
          deletedAt: null,
          lastLoginAt: { gte: since },
        },
      }),
      // A revision in progress still has a prior export. Deleted drafts retain usage.
      db.$queryRaw<Record<string, number>[]>`
      WITH drafts AS (
        SELECT status, claimed, "deletedAt",
          (status = 'DONE' OR "pdfData" IS NOT NULL) AS generated
        FROM resumes WHERE NOT "isCopy"
      )
      SELECT count(*)::int AS submissions,
        count(*) FILTER (WHERE generated)::int AS generated,
        count(*) FILTER (WHERE generated AND claimed)::int AS claimed,
        count(*) FILTER (WHERE generated AND NOT claimed AND "deletedAt" IS NULL)::int AS unclaimed,
        count(*) FILTER (WHERE generated AND claimed IS NULL AND "deletedAt" IS NULL)::int AS unknown,
        count(*) FILTER (WHERE status = 'FAILED')::int AS failed,
        count(*) FILTER (WHERE status = 'QUEUED')::int AS queued,
        count(*) FILTER (WHERE status = 'PROCESSING')::int AS processing
      FROM drafts`,
      db.$queryRaw<{ day: string; requests: number; registrations: number }[]>`
      WITH days AS (
        SELECT (current_timestamp AT TIME ZONE 'UTC')::date AS today
      ), calendar AS (
        SELECT generate_series(today::date - 29, today::date, interval '1 day')::date AS day FROM days
      ), activity AS (
        SELECT "createdAt"::date AS day, count(*)::int AS requests FROM resumes WHERE NOT "isCopy"
        AND "createdAt" >= (SELECT min(day) FROM calendar) GROUP BY 1
      ), signups AS (
        SELECT "createdAt"::date AS day, count(*)::int AS registrations FROM users
        WHERE "createdAt" >= (SELECT min(day) FROM calendar) GROUP BY 1
      )
      SELECT to_char(day, 'YYYY-MM-DD') AS day, coalesce(requests, 0) AS requests,
        coalesce(registrations, 0) AS registrations
      FROM calendar LEFT JOIN activity USING(day) LEFT JOIN signups USING(day)
      ORDER BY day`,
    ],
    { isolationLevel: "RepeatableRead" },
  );

  const plans = Object.fromEntries(
    tiers.map(({ tier, _count }) => [tier, _count]),
  );
  const users = tiers.reduce((sum, row) => sum + row._count, 0);
  const paid = (plans.TIER_1 ?? 0) + (plans.TIER_2 ?? 0) + (plans.TIER_3 ?? 0);
  return { updated: now, users, paid, recentLogins, plans, jobs, daily };
}

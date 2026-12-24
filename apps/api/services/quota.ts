import type { PrismaClient } from "@repo/db";

// A free account can prepare one locked preview. It counts toward a later upgrade.
export const limits = {
  FREE: 1,
  TIER_1: 3,
  TIER_2: 10,
  TIER_3: 50,
  TESTER: Infinity,
};

// Serialize creation per owner. Network calls stay outside the transaction.
export async function reserve(
  db: PrismaClient,
  userId: string,
  requestKey: string,
) {
  return db.$transaction(async (tx) => {
    const user = await tx.user.update({
      where: { id: userId },
      data: { updatedAt: new Date() },
      select: { tier: true },
    });
    const existing = await tx.resume.findUnique({
      where: { userId_requestKey: { userId, requestKey } },
    });
    if (existing) return { draft: existing, created: false };
    const limit = limits[user.tier];
    if (Number.isFinite(limit)) {
      const used = await tx.resume.count({
        where: { userId, status: { not: "FAILED" } },
      });
      if (used >= limit) return null;
    }
    const draft = await tx.resume.create({
      data: { userId, requestKey, title: "Resume", input: {} },
    });
    return { draft, created: true };
  });
}

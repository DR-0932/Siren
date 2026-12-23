import { createPrismaClient } from "@repo/db";
import { limits } from "./services/quota.ts";

// Run from a trusted operator shell only after confirming the payment.
async function setTier() {
  const [email, tier] = process.argv.slice(2);
  const url = process.env.DATABASE_URL;
  if (!url || !email || !Object.hasOwn(limits, tier))
    throw new Error(
      "Expected DATABASE_URL and arguments: email FREE|TIER_1|TIER_2|TIER_3|TESTER",
    );
  const db = createPrismaClient(url);
  try {
    const user = await db.user.update({
      where: {
        email: email.trim().toLowerCase(),
        status: "ACTIVE",
        deletedAt: null,
      },
      data: { tier: tier as keyof typeof limits },
      select: { id: true, tier: true },
    });
    console.log(user);
  } finally {
    await db.$disconnect();
  }
}
await setTier();

import { starterPrice } from "./pricing.ts";
import { randomUUID } from "node:crypto";
import { Router } from "express";
import type { PrismaClient } from "@repo/db";
import { validateReminder, validateDraftId } from "@repo/validation";
import { authControllers } from "./controllers/auth_controllers.ts";

// Never include resume contents, draft handles or credentials in the message.
export function reminderTemplate(
  ready: boolean,
  paid: boolean,
  unsubscribeKey: string,
) {
  const origin = new URL(process.env.PUBLIC_ORIGIN!);
  const price = starterPrice();
  const subject = ready
    ? paid
      ? "Your resume is ready"
      : "Your resume is waiting for just ₹" + price
    : "Come back and finish your resume";
  const action = ready
    ? "Sign in to open your saved draft."
    : "Bring your resume or a job description and continue building.";
  const stop = new URL("/reminders/unsubscribe/" + unsubscribeKey, origin).href;
  return {
    subject,
    text:
      subject +
      "\n" +
      action +
      "\n" +
      origin.origin +
      "\nStop reminders: " +
      stop,
    html: `<div style="max-width:520px;margin:auto;padding:32px;font:16px/1.6 Arial;color:#192c34"><strong>Folio</strong><h1>${subject}</h1><p>${action}</p><p><a href="${origin.origin}" style="background:#192c34;color:white;padding:12px 18px">Open Folio</a></p><small><a href="${stop}">Stop reminders</a></small></div>`,
  };
}

// Send at most one message per explicit opt-in and let the provider deduplicate retries.
export async function sendReminders(db: PrismaClient) {
  const { RESEND_API_KEY, REMINDER_FROM, PUBLIC_ORIGIN } = process.env;
  if (!RESEND_API_KEY || !REMINDER_FROM || !PUBLIC_ORIGIN) return;
  const users = await db.user.findMany({
    where: {
      status: "ACTIVE",
      deletedAt: null,
      reminderOptIn: true,
      reminderSent: null,
      reminderDue: { lte: new Date() },
      unsubscribeKey: { not: null },
    },
    select: {
      id: true,
      email: true,
      tier: true,
      unsubscribeKey: true,
      resumes: {
        where: { status: "DONE", deletedAt: null },
        select: { id: true },
        take: 1,
      },
    },
    take: 25,
    orderBy: { reminderDue: "asc" },
  });
  for (const user of users) {
    const key = user.unsubscribeKey!;
    const message = reminderTemplate(
      Boolean(user.resumes.length),
      user.tier !== "FREE",
      key,
    );
    const result = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + RESEND_API_KEY,
        "Content-Type": "application/json",
        "Idempotency-Key": "reminder-" + key,
      },
      body: JSON.stringify({
        from: REMINDER_FROM,
        to: [user.email],
        ...message,
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (result.ok)
      await db.user.updateMany({
        where: { id: user.id, unsubscribeKey: key },
        data: { reminderSent: new Date() },
      });
    else console.warn("Reminder delivery failed", result.status);
  }
}

// Use an explicit authenticated preference, separate from newsletter consent.
export function reminderRoutes(db: PrismaClient, secret: string) {
  const router = Router();
  const { authenticate } = authControllers(db, secret);
  router.get("/", authenticate, async (_req, res) => {
    const user = await db.user.findUniqueOrThrow({
      where: { id: res.locals.user.id },
      select: { reminderOptIn: true },
    });
    res.json({ enabled: user.reminderOptIn });
  });
  router.put("/", authenticate, async (req, res) => {
    const input = validateReminder(req.body);
    if (!input.success) return res.sendStatus(400);
    const enabled = input.data.enabled;
    await db.user.updateMany({
      where: { id: res.locals.user.id, reminderOptIn: !enabled },
      data: {
        reminderOptIn: enabled,
        unsubscribeKey: enabled ? randomUUID() : null,
        reminderDue: enabled ? new Date(Date.now() + 3600000) : null,
        reminderSent: null,
      },
    });
    res.json({ enabled });
  });
  router.get("/unsubscribe/:key", (_req, res) =>
    res
      .set("Referrer-Policy", "no-referrer")
      .send('<form method="post"><button>Stop Folio reminders</button></form>'),
  );
  router.post("/unsubscribe/:key", async (req, res) => {
    const key = validateDraftId(req.params.key);
    if (!key.success) return res.sendStatus(400);
    await db.user.updateMany({
      where: { unsubscribeKey: key.data },
      data: { reminderOptIn: false, reminderDue: null, unsubscribeKey: null },
    });
    res.send("Reminders stopped.");
  });
  return router;
}

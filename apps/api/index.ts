import { collectDrafts } from "./routes/jobs.ts";
import { sendReminders } from "./reminders.ts";
import { createPrismaClient } from "@repo/db";
import { createApp } from "./app.ts";

const { DATABASE_URL, JWT_SECRET, PORT } = process.env;
if (!DATABASE_URL || !JWT_SECRET)
  throw new Error("Set DATABASE_URL and JWT_SECRET");
const db = createPrismaClient(DATABASE_URL);
createApp(db, JWT_SECRET).listen(Number(PORT ?? 3002));

// Schedule after completion so slow requests cannot overlap the next batch.
async function backgroundWork() {
  try {
    await collectDrafts(db);
    await sendReminders(db);
  } catch {
    console.warn("Background work will retry");
  } finally {
    setTimeout(backgroundWork, 60000).unref();
  }
}
void backgroundWork();

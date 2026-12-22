import { createPrismaClient } from "@repo/db";
import { createApp } from "./app.ts";

const { DATABASE_URL, JWT_SECRET, PORT } = process.env;
if (!DATABASE_URL || !JWT_SECRET)
  throw new Error("Set DATABASE_URL and JWT_SECRET");
const db = createPrismaClient(DATABASE_URL);
createApp(db, JWT_SECRET).listen(Number(PORT ?? 3002));

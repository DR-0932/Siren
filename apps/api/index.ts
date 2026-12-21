import { Pool } from "pg";
import { createApp } from "./app.ts";

const { DATABASE_URL, JWT_SECRET, PORT } = process.env;
if (!DATABASE_URL || !JWT_SECRET)
  throw new Error("Set DATABASE_URL and JWT_SECRET");
const db = new Pool({ connectionString: DATABASE_URL });
db.on("error", (error) =>
  console.error("Idle database connection failed", error.message),
);
createApp(db, JWT_SECRET).listen(Number(PORT ?? 3001));

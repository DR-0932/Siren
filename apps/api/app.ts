import { adminRoutes } from "./routes/admin.ts";
import { healthRoutes } from "./routes/health.ts";
import { reminderRoutes } from "./reminders.ts";
import { jobRoutes } from "./routes/jobs.ts";
import express, {
  type Request,
  type Response,
  type NextFunction,
} from "express";
import type { PrismaClient } from "@repo/db";
import { authRoutes } from "./routes/auth_routes.ts";

// Keep Express’s four error parameters and avoid exposing database errors.
function handleError(
  err: Error & { type?: string; code?: string },
  _req: Request,
  res: Response,
  _next: NextFunction,
) {
  if (err.type === "entity.parse.failed")
    return res.status(400).json({ message: "Invalid JSON" });
  if (err.type === "entity.too.large")
    return res.status(413).json({ message: "Body too large" });
  console.error("API error", err.code ?? err.name);
  res.status(500).json({ message: "Internal server error" });
}

// Build the API without opening a port so tests can choose an ephemeral one.
export function createApp(db: PrismaClient, secret: string) {
  const app = express();
  app.disable("x-powered-by");
  app.use("/health", healthRoutes(db));
  app.use(express.json({ limit: "16kb" }));
  app.use("/api/auth", authRoutes(db, secret));
  app.use("/api/admin", adminRoutes(db, secret));
  app.use("/jobs", jobRoutes(db, secret));
  app.use("/reminders", reminderRoutes(db, secret));
  app.use(handleError);
  return app;
}

import express, { type ErrorRequestHandler } from "express";
import type { Pool } from "pg";
import { authRoutes } from "./routes/auth_routes.ts";

export function createApp(db: Pool, secret: string) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "16kb" }));
  app.use("/api/auth", authRoutes(db, secret));
  const handleError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err.type === "entity.parse.failed")
      return res.status(400).json({ message: "Invalid JSON" });
    if (err.type === "entity.too.large")
      return res.status(413).json({ message: "Body too large" });
    console.error("API error", err.code ?? err.name);
    res.status(500).json({ message: "Internal server error" });
  };
  app.use(handleError);
  return app;
}

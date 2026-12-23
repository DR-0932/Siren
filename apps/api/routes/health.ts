import { Router } from "express";
import type { PrismaClient } from "@repo/db";
import { live, readiness } from "../controllers/health.ts";

// Keep infrastructure probes separate from account and draft traffic.
export function healthRoutes(db: PrismaClient) {
  const router = Router();
  router.get("/live", live);
  router.get("/ready", readiness(db));
  return router;
}

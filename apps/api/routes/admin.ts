import { Router } from "express";
import type { PrismaClient } from "@repo/db";
import { authControllers } from "../controllers/auth_controllers.ts";
import { dashboard } from "../controllers/admin.ts";

// Authenticate against the live session before checking operator privileges.
export function adminRoutes(db: PrismaClient, secret: string) {
  const router = Router();
  router.get(
    "/metrics",
    authControllers(db, secret).authenticate,
    dashboard(db),
  );
  return router;
}

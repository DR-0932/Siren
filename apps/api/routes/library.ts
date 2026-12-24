import { Router } from "express";
import type { PrismaClient } from "@repo/db";
import { libraryControllers } from "../controllers/library.ts";

// Mount authenticated library operations under the existing jobs gateway.
export function libraryRoutes(db: PrismaClient) {
  const router = Router({ strict: true, caseSensitive: true });
  const actions = libraryControllers(db);
  router.get("/versions", actions.owner, actions.versions);
  router.post("/restore", actions.owner, actions.restore);
  router.patch("/title", actions.owner, actions.rename);
  router.delete("/draft", actions.owner, actions.remove);
  router.post("/duplicate", actions.owner, actions.duplicate);
  return router;
}

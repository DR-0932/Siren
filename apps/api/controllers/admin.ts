import type { Request, Response } from "express";
import type { PrismaClient } from "@repo/db";
import { loadMetrics } from "../services/metrics.ts";

// Keep aggregate activity private even when accessed through the web proxy.
export function dashboard(db: PrismaClient) {
  return async (_req: Request, res: Response) => {
    res.set("Cache-Control", "private, no-store");
    if (res.locals.user.role !== "ADMIN") {
      return res
        .status(403)
        .json({ message: "An administrator account is required." });
    }
    res.json(await loadMetrics(db));
  };
}

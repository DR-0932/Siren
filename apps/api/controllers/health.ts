import type { Request, Response } from "express";
import type { PrismaClient } from "@repo/db";

// Process liveness must stay independent of transient dependency outages.
export function live(_req: Request, res: Response) {
  res.set("Cache-Control", "no-store").sendStatus(204);
}

// Check database access and the authenticated worker without starting a model call.
export function readiness(db: PrismaClient) {
  // Return only a status code so probes cannot reveal configuration or user data.
  return async function ready(_req: Request, res: Response) {
    res.set("Cache-Control", "no-store");
    const key = process.env.AGENT_SERVICE_KEY;
    if (!key || key.length < 32) return res.status(503).end();

    try {
      const origin = process.env.AGENT_URL ?? "http://127.0.0.1:8000";
      const [agent] = await Promise.all([
        fetch(new URL("/health/ready", origin), {
          headers: { "X-Agent-Service-Key": key },
          redirect: "error",
          signal: AbortSignal.timeout(3000),
        }),
        db.resume.findFirst({ select: { id: true } }),
      ]);
      return res.status(agent.status === 204 ? 204 : 503).end();
    } catch {
      return res.status(503).end();
    }
  };
}

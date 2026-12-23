import type { Request, Response } from "express";
import type { PrismaClient } from "@repo/db";
import { validateRevision } from "@repo/validation";
import { agent } from "../clients/jobAgent.ts";

// Restore only on a definite expiry. Never replay a timed-out edit.
export async function requestRevision(
  db: PrismaClient,
  where: { id: string; userId: string },
  key: string,
  req: Request,
  res: Response,
) {
  const edit = validateRevision(req.body);
  if (!edit.success)
    return res.status(400).json({ detail: "Enter a valid revision." });

  let response = await agent(
    "/jobs/revise",
    key,
    JSON.stringify(edit.data),
    "application/json",
  );
  if (response.status === 404) {
    const saved = await db.resume.findUnique({
      where: {
        ...where,
        agentKey: key,
        status: "DONE",
        user: { tier: { not: "FREE" } },
      },
      select: { input: true },
    });
    const checkpoint = saved?.input;
    if (
      !checkpoint ||
      typeof checkpoint !== "object" ||
      !("sections" in checkpoint)
    ) {
      return res.status(410).json({
        detail:
          "This older draft has no saved editing session. Upload it again to edit.",
      });
    }
    response = await agent(
      "/jobs/restore",
      key,
      JSON.stringify({ ...edit.data, checkpoint }),
      "application/json",
    );
  }

  if (!response.ok) {
    return res.status(response.status).json({
      detail:
        response.status === 409
          ? "Another edit is in progress."
          : "Could not start this edit. Your saved draft is unchanged.",
    });
  }

  const accepted = await db.resume.updateMany({
    where: { ...where, agentKey: key, status: "DONE" },
    data: { status: "PROCESSING" },
  });
  if (!accepted.count)
    return res
      .status(409)
      .json({ detail: "This draft changed. Reload before editing." });
  return res.status(202).json({ status: "queued" });
}

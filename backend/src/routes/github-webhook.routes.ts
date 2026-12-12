import { Router, type Request } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { HttpError } from "../lib/http-error.js";
import { verifyGitHubSignature } from "../services/integration.service.js";
import { createIssueInTransaction } from "../services/incident.service.js";
import { publishIncidentCreated } from "../realtime/publisher.js";
import { apiRateLimit } from "../middleware/rate-limit.middleware.js";
import { lockWorkspace } from "../services/workspace.service.js";
const router = Router();
router.post("/:integrationId", apiRateLimit, async (req, res) => {
  if (env.DEMO_MODE)
    throw new HttpError(
      403,
      "DEMO_READ_ONLY",
      "External issue creation is disabled in demo mode.",
    );
  const integration = await prisma.integration.findUnique({
    where: { id: String(req.params.integrationId) },
  });
  const raw = (req as Request & { rawWebhookBody?: Buffer }).rawWebhookBody;
  if (
    !integration ||
    !raw ||
    !verifyGitHubSignature(
      integration.secretCipher,
      raw,
      req.get("x-hub-signature-256") ?? "",
    )
  )
    throw new HttpError(401, "INVALID_SIGNATURE", "Invalid webhook signature.");
  if (req.get("x-github-event") === "ping") {
    res.json({ success: true });
    return;
  }
  if (req.get("x-github-event") !== "issues" || req.body?.action !== "opened") {
    res.status(202).json({ ignored: true });
    return;
  }
  const body = z
    .object({
      issue: z.object({
        title: z.string().min(1).max(200),
        body: z.string().max(8000).nullable().optional(),
      }),
      repository: z.object({ full_name: z.string().max(200) }),
    })
    .safeParse(req.body);
  const deliveryId = req.get("x-github-delivery");
  if (
    !body.success ||
    !deliveryId ||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(deliveryId)
  )
    throw new HttpError(
      400,
      "INVALID_WEBHOOK",
      "Invalid GitHub issue payload or delivery ID.",
    );
  const result = await prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, integration.workspaceId);
    const previous = await tx.integrationDelivery.findUnique({
      where: {
        integrationId_deliveryId: { integrationId: integration.id, deliveryId },
      },
    });
    if (previous) return { id: previous.incidentId, duplicate: true };
    const actor = await tx.workspaceMember.findFirst({
      where: { workspaceId: integration.workspaceId, role: "ADMIN" },
      orderBy: { createdAt: "asc" },
    });
    if (!actor)
      throw new HttpError(
        409,
        "NO_ADMIN",
        "The workspace needs an active admin.",
      );
    const issue = await createIssueInTransaction(
      tx,
      actor.userId,
      {
        title: body.data.issue.title,
        description: `GitHub repository: ${body.data.repository.full_name}\n\n${body.data.issue.body ?? ""}`,
        labels: ["github"],
      },
      integration.workspaceId,
    );
    await tx.integrationDelivery.create({
      data: { integrationId: integration.id, deliveryId, incidentId: issue.id },
    });
    return { id: issue.id, duplicate: false };
  });
  if (!result.duplicate)
    publishIncidentCreated({
      workspaceId: integration.workspaceId,
      incidentId: result.id,
    });
  res.status(result.duplicate ? 200 : 201).json(result);
});
export default router;

import { Router } from "express";
import { createHash, randomBytes } from "node:crypto";
import { z } from "zod";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import { prisma } from "../lib/prisma.js";
import { HttpError } from "../lib/http-error.js";
import { createIncident } from "../services/incident.service.js";
import { encryptSecret } from "../services/integration.service.js";
import { createIncidentBodySchema } from "../validation/incident.validation.js";
import {
  lockWorkspace,
  requireWorkspaceAdmin,
} from "../services/workspace.service.js";
import { requireAssignee } from "../services/issue-work.service.js";
import { env } from "../config/env.js";
const router = Router();
router.use(authenticate);
const rule = z
  .object({
    name: z.string().trim().min(1).max(80),
    severity: z.enum(["SEV1", "SEV2", "SEV3", "SEV4"]).nullable().optional(),
    service: z.string().trim().max(80).nullable().optional(),
    assigneeId: z.string().cuid().nullable().optional(),
    label: z.string().trim().min(1).max(40).nullable().optional(),
    enabled: z.boolean().default(true),
  })
  .refine(
    (v) => v.assigneeId || v.label,
    "Choose an assignee or a label action.",
  );
router.get("/rules", async (req, res) =>
  res.json({
    rules: await prisma.automationRule.findMany({
      where: { workspaceId: req.user!.workspaceId },
      orderBy: { createdAt: "asc" },
      take: 20,
    }),
  }),
);
router.post(
  "/rules",
  authorize("ADMIN"),
  validateBody(rule),
  async (req, res) =>
    res.status(201).json(
      await prisma.$transaction(async (tx) => {
        await lockWorkspace(tx, req.user!.workspaceId);
        await requireWorkspaceAdmin(tx, req.user!.workspaceId, req.user!.id);
        if (
          (await tx.automationRule.count({
            where: { workspaceId: req.user!.workspaceId },
          })) >= 20
        )
          throw new HttpError(
            409,
            "RULE_LIMIT",
            "Keep up to 20 rules per workspace.",
          );
        await requireAssignee(tx, req.user!.workspaceId, req.body.assigneeId);
        return tx.automationRule.create({
          data: { ...req.body, workspaceId: req.user!.workspaceId },
        });
      }),
    ),
);
router.delete("/rules/:id", authorize("ADMIN"), async (req, res) => {
  const result = await prisma.automationRule.deleteMany({
    where: { id: String(req.params.id), workspaceId: req.user!.workspaceId },
  });
  if (!result.count) throw new HttpError(404, "NOT_FOUND", "Rule not found.");
  res.json({ success: true });
});
router.get("/integrations", authorize("ADMIN"), async (req, res) =>
  res.json({
    integrations: await prisma.integration.findMany({
      where: { workspaceId: req.user!.workspaceId },
      select: { id: true, name: true, createdAt: true },
      take: 5,
    }),
  }),
);
router.post(
  "/integrations",
  authorize("ADMIN"),
  validateBody(z.object({ name: z.string().trim().min(1).max(80) })),
  async (req, res) => {
    if (!env.API_PROXY_SECRET || env.API_PROXY_SECRET.length < 32)
      throw new HttpError(
        409,
        "INTEGRATION_CONFIG",
        "Configure a stable API_PROXY_SECRET of at least 32 characters before creating an integration.",
      );
    const secret = randomBytes(32).toString("base64url");
    const integration = await prisma.$transaction(async (tx) => {
      await lockWorkspace(tx, req.user!.workspaceId);
      await requireWorkspaceAdmin(tx, req.user!.workspaceId, req.user!.id);
      if (
        (await tx.integration.count({
          where: { workspaceId: req.user!.workspaceId },
        })) >= 5
      )
        throw new HttpError(
          409,
          "INTEGRATION_LIMIT",
          "Keep up to five GitHub connections.",
        );
      return tx.integration.create({
        data: {
          workspaceId: req.user!.workspaceId,
          name: req.body.name,
          tokenHash: createHash("sha256").update(secret).digest("hex"),
          secretCipher: encryptSecret(secret),
        },
        select: { id: true, name: true },
      });
    });
    res.status(201).json({
      ...integration,
      secret,
      webhookPath: `/api/webhooks/github/${integration.id}`,
    });
  },
);
router.delete("/integrations/:id", authorize("ADMIN"), async (req, res) => {
  const result = await prisma.integration.deleteMany({
    where: { id: String(req.params.id), workspaceId: req.user!.workspaceId },
  });
  if (!result.count)
    throw new HttpError(404, "NOT_FOUND", "Integration not found.");
  res.json({ success: true });
});
router.get("/export", async (req, res) => {
  const issues = await prisma.incident.findMany({
    where: { workspaceId: req.user!.workspaceId },
    orderBy: { createdAt: "desc" },
    take: 1000,
    include: { tasks: { take: 100 } },
  });
  res.json({
    format: "tracelorn-issues-v1",
    exportedAt: new Date().toISOString(),
    limit: 1000,
    total: await prisma.incident.count({
      where: { workspaceId: req.user!.workspaceId },
    }),
    issues,
  });
});
router.post(
  "/import",
  authorize("ADMIN"),
  validateBody(
    z.object({ issues: z.array(createIncidentBodySchema).min(1).max(50) }),
  ),
  async (req, res) => {
    // Each row is independent. Report completed rows explicitly if a later row fails.
    const imported: string[] = [];
    try {
      for (const issue of req.body.issues)
        imported.push(
          (await createIncident(req.user!.id, issue, req.user!.workspaceId)).id,
        );
    } catch {
      res.status(207).json({
        imported,
        message:
          "Import stopped. The listed issues were saved; remaining rows were not imported.",
      });
      return;
    }
    res.status(201).json({ imported });
  },
);
router.get("/insights", async (req, res) => {
  const workspaceId = req.user!.workspaceId,
    now = new Date();
  // Four bounded queries replace nine round trips. Keep every aggregate scoped
  // to the authenticated workspace; read fresh data rather than caching roles/data.
  const [counts, workload, oldest, response] = await Promise.all([
    prisma.$queryRaw<
      { overdue: number; blocked: number; unassigned: number; old: number }[]
    >`
      SELECT COUNT(*) FILTER (WHERE "dueAt" < ${now})::integer AS overdue,
        COUNT(*) FILTER (WHERE "blockedReason" IS NOT NULL)::integer AS blocked,
        COUNT(*) FILTER (WHERE "assignedToId" IS NULL)::integer AS unassigned,
        COUNT(*) FILTER (WHERE "createdAt" < ${new Date(now.getTime() - 7 * 86_400_000)})::integer AS old
      FROM "Incident" WHERE "workspaceId" = ${workspaceId} AND status <> 'RESOLVED'`,
    prisma.$queryRaw<{ userId: string | null; name: string; count: number }[]>`
      SELECT i."assignedToId" AS "userId", COALESCE(u.name, 'Unassigned') AS name, COUNT(*)::integer AS count
      FROM "Incident" i LEFT JOIN "User" u ON u.id = i."assignedToId"
      WHERE i."workspaceId" = ${workspaceId} AND i.status <> 'RESOLVED'
      GROUP BY i."assignedToId", u.name ORDER BY count DESC, i."assignedToId"`,
    prisma.incident.findMany({
      where: { workspaceId, status: { not: "RESOLVED" } },
      select: { id: true, title: true, number: true, createdAt: true },
      orderBy: { createdAt: "asc" },
      take: 5,
    }),
    prisma.$queryRaw<{ minutes: number | null; reopened: number }[]>`
      SELECT AVG(EXTRACT(EPOCH FROM (first_ack - created)) / 60)::double precision AS minutes,
        COALESCE(SUM(reopens), 0)::integer AS reopened FROM (
        SELECT i.id, i."createdAt" AS created,
          MIN(e."createdAt") FILTER (WHERE e.type = 'STATUS_CHANGED') AS first_ack,
          COUNT(*) FILTER (WHERE e.message LIKE 'Issue reopened:%') AS reopens
        FROM "Incident" i LEFT JOIN "IncidentEvent" e ON e."incidentId" = i.id
        WHERE i."workspaceId" = ${workspaceId} GROUP BY i.id, i."createdAt"
      ) responses`,
  ]);
  res.json({
    overdue: counts[0]?.overdue ?? 0,
    blocked: counts[0]?.blocked ?? 0,
    unassigned: counts[0]?.unassigned ?? 0,
    olderThanSevenDays: counts[0]?.old ?? 0,
    acknowledgementMinutes: response[0]?.minutes ?? null,
    reopenEvents: response[0]?.reopened ?? 0,
    oldest,
    workload,
  });
});
export default router;

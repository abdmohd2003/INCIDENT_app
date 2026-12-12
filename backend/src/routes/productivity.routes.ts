import { env } from "../config/env.js";
import { durableAIState, requestPendingDispatch } from "../serverless/jobs.js";
import { lockWorkspace } from "../services/workspace.service.js";
import { requestAIDraft } from "../services/ai-draft.service.js";
import { AI_ERROR_MESSAGES } from "../ai/explanation.types.js";
import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import { prisma } from "../lib/prisma.js";
import { HttpError } from "../lib/http-error.js";
import { getIncidentsQuerySchema } from "../validation/incident.validation.js";

export const builtInTemplates = [
  {
    id: "bug",
    name: "Bug report",
    title: "",
    severity: "SEV3",
    description:
      "What happened?\n\nWhat did you expect?\n\nSteps to reproduce\n1. \n\nAffected users or service\n\n",
  },
  {
    id: "outage",
    name: "Service outage",
    title: "",
    severity: "SEV2",
    description:
      "Affected service\n\nWhen did it start?\n\nObserved impact\n\nWhat has already been checked?\n\n",
  },
  {
    id: "access",
    name: "Access problem",
    title: "",
    severity: "SEV3",
    description:
      "Which service do you need?\n\nWhat is preventing access?\n\nWho is affected?\n\nDo not include passwords or access keys.\n",
  },
  {
    id: "general",
    name: "General request",
    title: "",
    severity: "SEV4",
    description:
      "What do you need help with?\n\nWhy is it needed?\n\nDesired outcome\n\n",
  },
];
const router = Router();
router.use(authenticate);
router.get("/revision", async (req, res) => {
  const workspace = await prisma.workspace.findUniqueOrThrow({
    where: { id: req.user!.workspaceId },
    select: { revision: true },
  });
  if (env.HOSTING_MODE === "serverless") requestPendingDispatch();
  res.setHeader("Cache-Control", "no-store");
  res.json(workspace);
});
router.get("/templates", async (req, res) =>
  res.json({
    templates: [
      ...builtInTemplates,
      ...(await prisma.issueTemplate.findMany({
        where: { workspaceId: req.user!.workspaceId },
        orderBy: { createdAt: "asc" },
        take: 50,
      })),
    ],
  }),
);
router.post(
  "/templates",
  authorize("ADMIN"),
  validateBody(
    z.object({
      name: z.string().trim().min(1).max(80),
      title: z.string().max(200).default(""),
      description: z.string().max(10_000),
      severity: z.enum(["SEV1", "SEV2", "SEV3", "SEV4"]).default("SEV3"),
    }),
  ),
  async (req, res) => {
    res.status(201).json(
      await prisma.$transaction(async (tx) => {
        await lockWorkspace(tx, req.user!.workspaceId);
        if (
          (await tx.issueTemplate.count({
            where: { workspaceId: req.user!.workspaceId },
          })) >= 50
        )
          throw new HttpError(
            409,
            "TEMPLATE_LIMIT",
            "A workspace can have up to 50 custom templates.",
          );
        return tx.issueTemplate.create({
          data: { ...req.body, workspaceId: req.user!.workspaceId },
        });
      }),
    );
  },
);
router.delete("/templates/:id", authorize("ADMIN"), async (req, res) => {
  const deleted = await prisma.issueTemplate.deleteMany({
    where: { id: String(req.params.id), workspaceId: req.user!.workspaceId },
  });
  if (!deleted.count)
    throw new HttpError(404, "NOT_FOUND", "Template not found.");
  res.json({ success: true });
});
router.get("/views", async (req, res) =>
  res.json({
    views: await prisma.savedView.findMany({
      where: {
        workspaceId: req.user!.workspaceId,
        OR: [{ userId: req.user!.id }, { shared: true }],
      },
      orderBy: { createdAt: "asc" },
      take: 100,
    }),
  }),
);
router.post(
  "/views",
  validateBody(
    z.object({
      name: z.string().trim().min(1).max(80),
      shared: z.boolean().default(false),
      filters: getIncidentsQuerySchema.omit({ page: true, limit: true }),
    }),
  ),
  async (req, res) => {
    const { workspaceId, id: userId, role } = req.user!;
    if (req.body.shared && role !== "ADMIN")
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Only admins can publish shared views.",
      );
    res.status(201).json(
      await prisma.$transaction(async (tx) => {
        await lockWorkspace(tx, workspaceId);
        if (
          (await tx.savedView.count({ where: { workspaceId, userId } })) >= 30
        )
          throw new HttpError(
            409,
            "VIEW_LIMIT",
            "Keep up to 30 saved views per workspace.",
          );
        return tx.savedView.create({
          data: { ...req.body, workspaceId, userId },
        });
      }),
    );
  },
);
router.delete("/views/:id", async (req, res) => {
  const deleted = await prisma.savedView.deleteMany({
    where: {
      id: String(req.params.id),
      workspaceId: req.user!.workspaceId,
      ...(req.user!.role === "ADMIN" ? {} : { userId: req.user!.id }),
    },
  });
  if (!deleted.count)
    throw new HttpError(404, "NOT_FOUND", "Saved view not found.");
  res.json({ success: true });
});
router.post(
  "/ai-drafts",
  authorize("ADMIN", "RESPONDER"),
  validateBody(z.object({ notes: z.string().trim().min(10).max(6000) })),
  async (req, res) =>
    res.status(202).json(await requestAIDraft(req.body.notes, req.user!)),
);
router.get("/ai-drafts/:id", async (req, res) => {
  const record = await prisma.aIDraft.findFirst({
    where: {
      id: String(req.params.id),
      workspaceId: req.user!.workspaceId,
      userId: req.user!.id,
    },
    select: {
      id: true,
      status: true,
      result: true,
      errorCode: true,
      updatedAt: true,
    },
  });
  if (!record) throw new HttpError(404, "NOT_FOUND", "Draft not found.");
  if (
    ["QUEUED", "PROCESSING"].includes(record.status) &&
    (env.HOSTING_MODE === "serverless"
      ? ["FAILED", "COMPLETED"].includes(
          (await durableAIState(record.id))?.status ??
            (Date.now() - record.updatedAt.getTime() > 120_000
              ? "FAILED"
              : "PENDING"),
        )
      : Date.now() - record.updatedAt.getTime() > 120_000)
  ) {
    await prisma.aIDraft.updateMany({
      where: { id: record.id, status: record.status },
      data: { status: "FAILED", errorCode: "AI_UNAVAILABLE" },
    });
    record.status = "FAILED";
    record.errorCode = "AI_UNAVAILABLE";
  }
  res.json({
    ...record,
    errorMessage: record.errorCode
      ? (AI_ERROR_MESSAGES[record.errorCode] ??
        AI_ERROR_MESSAGES.AI_UNAVAILABLE)
      : null,
  });
});
export default router;

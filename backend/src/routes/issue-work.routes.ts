import { Router, type Request } from "express";
import { z } from "zod";
import { prisma } from "../lib/prisma.js";
import { HttpError } from "../lib/http-error.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";
import {
  validateBody,
  validateParams,
} from "../middleware/validate.middleware.js";
import { incidentIdParamsSchema } from "../validation/incident.validation.js";
import {
  getIssueWork,
  requireIssue,
  requireAssignee,
  writeIssue,
} from "../services/issue-work.service.js";

const router = Router({ mergeParams: true });
const idOf = (req: Request) => String(req.params.id);
router.use(authenticate, validateParams(incidentIdParamsSchema));
const date = z.iso.datetime().nullable().optional();
const resolution = z.object({
  summary: z.string().trim().min(1).max(3000),
  cause: z.string().max(3000).default("Not confirmed"),
  fix: z.string().trim().min(1).max(3000),
  verification: z.string().trim().min(1).max(3000),
  followUp: z.string().max(3000).default(""),
});
router.get("/", async (req, res) =>
  res.json(await getIssueWork(idOf(req), req.user!)),
);
router.patch(
  "/details",
  authorize("ADMIN", "RESPONDER"),
  validateBody(
    z
      .object({
        dueAt: date,
        blockedReason: z.string().trim().max(1000).nullable().optional(),
        service: z.string().trim().max(80).nullable().optional(),
        labels: z.array(z.string().trim().min(1).max(40)).max(10).optional(),
        resolution: resolution.nullable().optional(),
      })
      .refine((v) => Object.keys(v).length > 0),
  ),
  async (req, res) => {
    const data = {
      ...req.body,
      ...(req.body.dueAt !== undefined ? { remindedAt: null } : {}),
      ...(req.body.labels ? { labels: [...new Set(req.body.labels)] } : {}),
    };
    res.json(
      await writeIssue(
        idOf(req),
        req.user!,
        "Issue planning or resolution updated",
        (tx) => tx.incident.update({ where: { id: idOf(req) }, data }),
      ),
    );
  },
);
const taskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  assignedToId: z.string().cuid().nullable().optional(),
  dueAt: date,
});
router.post(
  "/tasks",
  authorize("ADMIN", "RESPONDER"),
  validateBody(taskSchema),
  async (req, res) => {
    const id = idOf(req);
    res.status(201).json(
      await writeIssue(id, req.user!, "Task added", async (tx) => {
        if ((await tx.issueTask.count({ where: { incidentId: id } })) >= 100)
          throw new HttpError(
            409,
            "TASK_LIMIT",
            "An issue can have up to 100 tasks.",
          );
        await requireAssignee(tx, req.user!.workspaceId, req.body.assignedToId);
        return tx.issueTask.create({ data: { ...req.body, incidentId: id } });
      }),
    );
  },
);
router.patch(
  "/tasks/:taskId",
  authorize("ADMIN", "RESPONDER"),
  validateBody(taskSchema.partial().extend({ done: z.boolean().optional() })),
  async (req, res) =>
    res.json(
      await writeIssue(idOf(req), req.user!, "Task updated", async (tx) => {
        await requireAssignee(tx, req.user!.workspaceId, req.body.assignedToId);
        const result = await tx.issueTask.updateMany({
          where: { id: String(req.params.taskId), incidentId: idOf(req) },
          data: req.body,
        });
        if (!result.count)
          throw new HttpError(404, "NOT_FOUND", "Task not found.");
        return { success: true };
      }),
    ),
);
router.delete(
  "/tasks/:taskId",
  authorize("ADMIN", "RESPONDER"),
  async (req, res) =>
    res.json(
      await writeIssue(idOf(req), req.user!, "Task removed", async (tx) => {
        const deleted = await tx.issueTask.deleteMany({
          where: { id: String(req.params.taskId), incidentId: idOf(req) },
        });
        if (!deleted.count)
          throw new HttpError(404, "NOT_FOUND", "Task not found.");
        return { success: true };
      }),
    ),
);
router.put(
  "/watch",
  validateBody(z.object({ watching: z.boolean() })),
  async (req, res) => {
    const incidentId = idOf(req);
    await requireIssue(incidentId, req.user!.workspaceId);
    if (req.body.watching)
      await prisma.issueWatcher.upsert({
        where: { incidentId_userId: { incidentId, userId: req.user!.id } },
        create: {
          incidentId,
          userId: req.user!.id,
          workspaceId: req.user!.workspaceId,
        },
        update: {},
      });
    else
      await prisma.issueWatcher.deleteMany({
        where: { incidentId, userId: req.user!.id },
      });
    res.json({ success: true });
  },
);
router.post(
  "/links",
  authorize("ADMIN", "RESPONDER"),
  validateBody(
    z.object({
      targetId: z.string().cuid(),
      kind: z.enum(["related", "blocks", "duplicate"]),
    }),
  ),
  async (req, res) =>
    res.status(201).json(
      await writeIssue(
        idOf(req),
        req.user!,
        "Issue relationship added",
        async (tx) => {
          const sourceId = idOf(req),
            { targetId, kind } = req.body;
          if (sourceId === targetId)
            throw new HttpError(409, "SELF_LINK", "Choose a different issue.");
          if (
            !(await tx.incident.findUnique({
              where: { id: targetId, workspaceId: req.user!.workspaceId },
            }))
          )
            throw new HttpError(
              404,
              "INCIDENT_NOT_FOUND",
              "Related issue not found.",
            );
          if (
            (await tx.issueLink.count({
              where: { OR: [{ sourceId }, { targetId: sourceId }] },
            })) >= 50
          )
            throw new HttpError(
              409,
              "LINK_LIMIT",
              "Keep up to 50 relationships per issue.",
            );
          return tx.issueLink.upsert({
            where: { sourceId_targetId_kind: { sourceId, targetId, kind } },
            create: { sourceId, targetId, kind },
            update: {},
          });
        },
      ),
    ),
);
router.delete(
  "/links/:linkId",
  authorize("ADMIN", "RESPONDER"),
  async (req, res) =>
    res.json(
      await writeIssue(
        idOf(req),
        req.user!,
        "Issue relationship removed",
        async (tx) => {
          const deleted = await tx.issueLink.deleteMany({
            where: {
              id: String(req.params.linkId),
              OR: [{ sourceId: idOf(req) }, { targetId: idOf(req) }],
            },
          });
          if (!deleted.count)
            throw new HttpError(404, "NOT_FOUND", "Relationship not found.");
          return { success: true };
        },
      ),
    ),
);
router.post(
  "/attachments",
  authorize("ADMIN", "RESPONDER"),
  validateBody(
    z.object({
      name: z
        .string()
        .trim()
        .min(1)
        .max(120)
        .regex(/^[^/\\\x00-\x1f]+$/),
      contentType: z.enum([
        "image/png",
        "image/jpeg",
        "text/plain",
        "application/pdf",
      ]),
      base64: z
        .string()
        .max(350_000)
        .regex(/^[A-Za-z0-9+/]*={0,2}$/),
    }),
  ),
  async (req, res) =>
    res.status(201).json(
      await writeIssue(idOf(req), req.user!, "Attachment added", async (tx) => {
        const data = Buffer.from(req.body.base64, "base64");
        if (!data.length || data.length > 256 * 1024)
          throw new HttpError(413, "FILE_LIMIT", "Choose a file up to 256 KB.");
        const total = await tx.issueAttachment.aggregate({
          where: { incident: { workspaceId: req.user!.workspaceId } },
          _sum: { size: true },
        });
        if (
          (total._sum.size ?? 0) + data.length > 20 * 1024 * 1024 ||
          (await tx.issueAttachment.count({
            where: { incidentId: idOf(req) },
          })) >= 10
        )
          throw new HttpError(
            409,
            "STORAGE_LIMIT",
            "Keep up to 10 files per issue and 20 MB per workspace.",
          );
        const file = await tx.issueAttachment.create({
          data: {
            incidentId: idOf(req),
            name: req.body.name,
            contentType: req.body.contentType,
            size: data.length,
            data,
          },
        });
        return { id: file.id, name: file.name, size: file.size };
      }),
    ),
);
router.get("/attachments/:fileId", async (req, res) => {
  await requireIssue(idOf(req), req.user!.workspaceId);
  const file = await prisma.issueAttachment.findFirst({
    where: { id: String(req.params.fileId), incidentId: idOf(req) },
  });
  if (!file) throw new HttpError(404, "NOT_FOUND", "Attachment not found.");
  res.json({
    name: file.name,
    base64: Buffer.from(file.data).toString("base64"),
  });
});
router.delete(
  "/attachments/:fileId",
  authorize("ADMIN", "RESPONDER"),
  async (req, res) =>
    res.json(
      await writeIssue(
        idOf(req),
        req.user!,
        "Attachment removed",
        async (tx) => {
          const deleted = await tx.issueAttachment.deleteMany({
            where: { id: String(req.params.fileId), incidentId: idOf(req) },
          });
          if (!deleted.count)
            throw new HttpError(404, "NOT_FOUND", "Attachment not found.");
          return { success: true };
        },
      ),
    ),
);
export default router;

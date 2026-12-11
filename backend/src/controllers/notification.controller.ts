import type { Request, Response } from "express";
import { prisma } from "../lib/prisma.js";
import { HttpError } from "../lib/http-error.js";

export async function getNotificationsController(req: Request, res: Response) {
  const { page, limit } = res.locals.validatedQuery as { page: number; limit: number };
  const where = { userId: req.user!.id, workspaceId: req.user!.workspaceId };
  const [records, total] = await prisma.$transaction([
    prisma.notification.findMany({ where, orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: (page - 1) * limit, take: limit,
      include: { receipts: { where: { sessionId: req.user!.sessionId }, select: { readAt: true } } } }),
    prisma.notification.count({ where }),
  ]);
  res.json({ data: records.map(({ receipts, ...record }) => ({ ...record, isRead: record.isRead || receipts.length > 0 })),
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}
export async function markNotificationRead(req: Request, res: Response) {
  const notificationId = String(req.params.id);
  const record = await prisma.notification.findFirst({ where: { id: notificationId, userId: req.user!.id, workspaceId: req.user!.workspaceId } });
  if (!record) throw new HttpError(404, "NOTIFICATION_NOT_FOUND", "Notification not found");
  await prisma.notificationReceipt.upsert({
    where: { sessionId_notificationId: { sessionId: req.user!.sessionId, notificationId } },
    create: { sessionId: req.user!.sessionId, notificationId }, update: {},
  });
  res.json({ success: true });
}

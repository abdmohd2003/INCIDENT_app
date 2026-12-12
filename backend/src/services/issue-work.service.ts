import { env } from "../config/env.js";
import type { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { HttpError } from "../lib/http-error.js";
import { lockWorkspace } from "./workspace.service.js";
import { publishIncidentUpdated } from "../realtime/publisher.js";

type Actor = { id: string; workspaceId: string };
export async function requireIssue(id: string, workspaceId: string) {
  const issue = await prisma.incident.findUnique({
    where: { id, workspaceId },
  });
  if (!issue)
    throw new HttpError(404, "INCIDENT_NOT_FOUND", "Issue not found.");
  return issue;
}
export async function writeIssue<T>(
  id: string,
  actor: Actor,
  message: string,
  action: (tx: Prisma.TransactionClient) => Promise<T>,
) {
  const value = await prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, actor.workspaceId);
    const member = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: actor.workspaceId,
          userId: actor.id,
        },
      },
    });
    if (!member || member.role === "VIEWER")
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Only admins and responders can change issue work.",
      );
    if (
      !(await tx.incident.findUnique({
        where: { id, workspaceId: actor.workspaceId },
      }))
    )
      throw new HttpError(404, "INCIDENT_NOT_FOUND", "Issue not found.");
    const value = await action(tx);
    await tx.incident.update({
      where: { id },
      data: { updatedAt: new Date() },
    });
    await tx.incidentEvent.create({
      data: { incidentId: id, userId: actor.id, type: "UPDATED", message },
    });
    return value;
  });
  publishIncidentUpdated({
    workspaceId: actor.workspaceId,
    incidentId: id,
    userId: actor.id,
  });
  return value;
}
export async function requireAssignee(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  userId?: string | null,
) {
  if (!userId) return;
  const member = await tx.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
  });
  if (!member || member.role === "VIEWER")
    throw new HttpError(
      409,
      "INVALID_ASSIGNEE",
      "Choose an admin or responder in this workspace.",
    );
}
export async function getIssueWork(id: string, actor: Actor) {
  await requireIssue(id, actor.workspaceId);
  const [tasks, attachments, outgoing, incoming, watchers] = await Promise.all([
    prisma.issueTask.findMany({
      where: { incidentId: id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 100,
    }),
    prisma.issueAttachment.findMany({
      where: { incidentId: id },
      select: {
        id: true,
        name: true,
        contentType: true,
        size: true,
        createdAt: true,
      },
      orderBy: { createdAt: "desc" },
      take: 10,
    }),
    prisma.issueLink.findMany({
      where: { sourceId: id, target: { workspaceId: actor.workspaceId } },
      include: {
        target: {
          select: { id: true, title: true, number: true, status: true },
        },
      },
      take: 50,
    }),
    prisma.issueLink.findMany({
      where: { targetId: id, source: { workspaceId: actor.workspaceId } },
      include: {
        source: {
          select: { id: true, title: true, number: true, status: true },
        },
      },
      take: 50,
    }),
    prisma.issueWatcher.findMany({
      where: { incidentId: id, workspaceId: actor.workspaceId },
      select: { userId: true },
      take: 100,
    }),
  ]);
  return {
    tasks,
    attachments,
    links: [
      ...outgoing.map((l) => ({ id: l.id, kind: l.kind, issue: l.target })),
      ...incoming.map((l) => ({
        id: l.id,
        kind: l.kind === "blocks" ? "blocked by" : l.kind,
        issue: l.source,
      })),
    ],
    watching: watchers.some((w) => w.userId === actor.id),
    watcherCount: watchers.length,
  };
}

export async function sendDueReminders(now = new Date()) {
  const due = await prisma.incident.findMany({
    where: {
      dueAt: { lte: now },
      remindedAt: null,
      status: { not: "RESOLVED" },
    },
    select: {
      id: true,
      workspaceId: true,
      assignedToId: true,
      createdById: true,
    },
    take: env.HOSTING_MODE === "serverless" ? 10 : 100,
    orderBy: { dueAt: "asc" },
  });
  let sent = 0;
  for (const issue of due)
    await prisma.$transaction(async (tx) => {
      const claimed = await tx.incident.updateMany({
        where: {
          id: issue.id,
          remindedAt: null,
          dueAt: { lte: now },
          status: { not: "RESOLVED" },
        },
        data: { remindedAt: now },
      });
      if (!claimed.count) return;
      const recipients = await tx.workspaceMember.findMany({
        where: {
          workspaceId: issue.workspaceId,
          userId: {
            in: [
              ...new Set(
                [issue.createdById, issue.assignedToId].filter(
                  (id): id is string => Boolean(id),
                ),
              ),
            ],
          },
          notifyAssignments: true,
        },
        select: { userId: true },
      });
      if (recipients.length)
        await tx.notification.createMany({
          data: recipients.map((r) => ({
            userId: r.userId,
            workspaceId: issue.workspaceId,
            incidentId: issue.id,
            type: "INCIDENT_UPDATED" as const,
            message: "An open issue has passed its due date.",
          })),
        });
      sent += recipients.length;
    });
  return sent;
}

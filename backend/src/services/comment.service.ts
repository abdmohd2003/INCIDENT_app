import { lockWorkspace } from "./workspace.service.js";
import { prisma } from "../lib/prisma.js";
import { publishIncidentCommentAdded } from "../realtime/publisher.js";
import { HttpError } from "../lib/http-error.js";

export const createComment = async (
  incidentId: string,
  userId: string,
  content: string,
  workspaceId: string,
) => {
  const incident = await prisma.incident.findUnique({
    where: {
      id: incidentId,
      workspaceId,
    },
  });

  if (!incident) {
    throw new HttpError(404, "INCIDENT_NOT_FOUND", "Issue not found");
  }

  const comment = await prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const actor = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    if (!actor || actor.role === "VIEWER")
      throw new HttpError(
        403,
        "FORBIDDEN",
        "Only admins and responders can add comments.",
      );
    const watched = await tx.issueWatcher.findMany({
      where: { incidentId, workspaceId },
      select: { userId: true },
    });
    const members = await tx.workspaceMember.findMany({
      where: { workspaceId, notifyComments: true, userId: { not: userId } },
      include: { user: { select: { email: true } } },
    });
    const recipients = members.filter(
      (m) =>
        watched.some((w) => w.userId === m.userId) ||
        content.toLowerCase().includes(`@${m.user.email.toLowerCase()}`),
    );
    if (recipients.length)
      await tx.notification.createMany({
        data: recipients.map((m) => ({
          userId: m.userId,
          workspaceId,
          incidentId,
          type: "INCIDENT_COMMENT_ADDED" as const,
          message: "A watched issue or a mention has a new comment.",
        })),
      });
    const comment = await tx.incidentComment.create({
      data: {
        content,
        incidentId,
        userId,
      },
      include: {
        user: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    await tx.incidentEvent.create({
      data: {
        type: "COMMENT_ADDED",
        message: `${comment.user.name} added a comment`,
        incidentId,
        userId,
      },
    });
    return comment;
  });

  publishIncidentCommentAdded({
    workspaceId,
    incidentId,
    userId,
    commentId: comment.id,
  });

  return comment;
};

export const getIncidentComments = async (
  incidentId: string,
  workspaceId: string,
) => {
  if (
    !(await prisma.incident.findUnique({
      where: { id: incidentId, workspaceId },
      select: { id: true },
    }))
  )
    throw new HttpError(404, "INCIDENT_NOT_FOUND", "Issue not found");
  return prisma.incidentComment.findMany({
    where: {
      incidentId,
      incident: { workspaceId },
    },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    orderBy: {
      createdAt: "asc",
    },
  });
};

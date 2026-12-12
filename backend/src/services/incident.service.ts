import { automationForCreate } from "./automation.service.js";
import { prisma } from "../lib/prisma.js";
import { Prisma } from "@prisma/client";
import { createNotification } from "./notification.service.js";
import { enqueueNotificationEmail } from "../queues/notification.queue.js";
import {
  publishIncidentAssigned,
  publishIncidentCreated,
  publishIncidentResolved,
  publishIncidentStatusChanged,
  publishIncidentUpdated,
} from "../realtime/publisher.js";
import { isEmailDeliveryEnabled } from "./email.service.js";
import { logger } from "../lib/logger.js";
import { HttpError } from "../lib/http-error.js";
import { lockWorkspace } from "./workspace.service.js";

type IncidentStatus =
  "OPEN" | "INVESTIGATING" | "MITIGATING" | "RESOLVING" | "RESOLVED";

type IncidentSeverity = "SEV1" | "SEV2" | "SEV3" | "SEV4";

type NotificationType =
  | "INCIDENT_ASSIGNED"
  | "INCIDENT_STATUS_CHANGED"
  | "INCIDENT_COMMENT_ADDED"
  | "INCIDENT_UPDATED";

const allowedTransitions: Record<IncidentStatus, readonly IncidentStatus[]> = {
  OPEN: ["INVESTIGATING"],
  INVESTIGATING: ["MITIGATING"],
  MITIGATING: ["RESOLVING"],
  RESOLVING: ["RESOLVED"],
  RESOLVED: [],
};

export type CreateIssueInput = {
  title: string;
  description?: string;
  severity?: IncidentSeverity;
  labels?: string[];
  service?: string;
  dueAt?: string | null;
};
export async function createIssueInTransaction(
  tx: Prisma.TransactionClient,
  userId: string,
  data: CreateIssueInput,
  workspaceId: string,
) {
  const counter = await tx.workspace.update({
    where: { id: workspaceId },
    data: { issueCounter: { increment: 1 } },
  });
  const automation = await automationForCreate(
    tx,
    workspaceId,
    data.severity ?? "SEV3",
    data.service,
  );
  const incident = await tx.incident.create({
    data: {
      ...data,
      workspaceId,
      number: counter.issueCounter,
      labels: [
        ...new Set([...(data.labels ?? []), ...automation.labels]),
      ].slice(0, 10),
      assignedToId: automation.assignedToId,
      createdById: userId,
    },
  });
  await tx.incidentEvent.create({
    data: {
      type: "CREATED",
      message: "Issue created",
      incidentId: incident.id,
      userId,
    },
  });
  if (automation.assignedToId) {
    await tx.incidentEvent.create({
      data: {
        type: "ASSIGNED",
        message: "Issue assigned by a workspace automation rule",
        incidentId: incident.id,
        userId,
      },
    });
    const member = await tx.workspaceMember.findUnique({
      where: {
        workspaceId_userId: { workspaceId, userId: automation.assignedToId },
      },
    });
    if (member?.notifyAssignments)
      await tx.notification.create({
        data: {
          workspaceId,
          userId: automation.assignedToId,
          incidentId: incident.id,
          type: "INCIDENT_ASSIGNED",
          message: "An issue was assigned to you by a workspace rule.",
        },
      });
  }
  return incident;
}
export const createIncident = async (
  userId: string,
  data: CreateIssueInput,
  workspaceId: string,
) => {
  const incident = await prisma.$transaction((tx) =>
    createIssueInTransaction(tx, userId, data, workspaceId),
  );
  publishIncidentCreated({
    workspaceId,
    incidentId: incident.id,
    incident,
    userId,
  });
  return incident;
};

export const getIncidents = async (
  {
    page = 1,
    limit = 10,
    search,
    severity,
    status,
    assigneeId,
    queue,
    currentUserId,
    due,
    label,
    service,
    sortBy = "createdAt",
    sortOrder = "desc",
  }: {
    queue?: "mine" | "unassigned" | "critical" | "active";
    currentUserId?: string;
    due?: "overdue" | "soon";
    label?: string;
    service?: string;
    page?: number;
    limit?: number;
    search?: string;
    severity?: "SEV1" | "SEV2" | "SEV3" | "SEV4";
    status?: "OPEN" | "INVESTIGATING" | "MITIGATING" | "RESOLVING" | "RESOLVED";
    assigneeId?: string;
    sortBy?: "createdAt" | "updatedAt" | "title" | "severity" | "status";
    sortOrder?: "asc" | "desc";
  },
  workspaceId: string,
) => {
  const safePage = Math.max(1, page);
  const safeLimit = Math.min(Math.max(1, limit), 100);

  const skip = (safePage - 1) * safeLimit;

  const where: Prisma.IncidentWhereInput = { workspaceId };

  if (queue) {
    where.status = { not: "RESOLVED" };
    if (queue === "mine") where.assignedToId = currentUserId;
    if (queue === "unassigned") where.assignedToId = null;
    if (queue === "critical") where.severity = "SEV1";
  }

  if (label) where.labels = { has: label };
  if (service) where.service = service;
  if (due) {
    where.status = { not: "RESOLVED" };
    where.dueAt =
      due === "overdue"
        ? { lt: new Date() }
        : { gte: new Date(), lte: new Date(Date.now() + 3 * 86_400_000) };
  }
  if (search) {
    const reference = /^TRC-(\d+)$/i.exec(search);
    const number = reference ? Number(reference[1]) : null;
    where.OR = [
      ...(number !== null &&
      Number.isSafeInteger(number) &&
      number <= 2_147_483_647
        ? [{ number }]
        : []),
      {
        title: {
          contains: search,
          mode: "insensitive",
        },
      },
      {
        description: {
          contains: search,
          mode: "insensitive",
        },
      },
    ];
  }

  if (severity) {
    where.severity = severity;
  }

  if (status) {
    where.status = status;
  }

  if (assigneeId) {
    where.assignedToId = assigneeId;
  }

  const [incidents, total] = await prisma.$transaction([
    prisma.incident.findMany({
      where,
      skip,
      take: safeLimit,
      orderBy: {
        [sortBy]: sortOrder,
      },
      include: {
        assignedTo: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    }),

    prisma.incident.count({
      where,
    }),
  ]);

  return {
    incidents,
    pagination: {
      page: safePage,
      limit: safeLimit,
      total,
      totalPages: Math.ceil(total / safeLimit),
    },
  };
};

// GET INCIDENT BY ID
export const getIncidentById = async (id: string, workspaceId: string) => {
  return prisma.incident.findUnique({
    where: {
      id,
      workspaceId,
    },
    include: {
      assignedTo: { select: { id: true, name: true, email: true, role: true } },
      createdBy: { select: { id: true, name: true, email: true } },
    },
  });
};

// UPDATE INCIDENT
export const updateIncident = async (
  id: string,
  userId: string,
  data: {
    title?: string;
    description?: string;
    severity?: IncidentSeverity;
  },
  workspaceId: string,
) => {
  const incident = await prisma.$transaction(async (tx) => {
    const incident = await tx.incident.update({
      where: { id, workspaceId },
      data,
    });

    await tx.incidentEvent.create({
      data: {
        type: "UPDATED",
        message: "Issue details updated",
        incidentId: id,
        userId,
      },
    });

    return incident;
  });

  publishIncidentUpdated({
    workspaceId,
    incidentId: incident.id,
    incident,
    userId,
  });
  return incident;
};

// CHANGE INCIDENT STATUS
export const transitionIncidentStatus = async (
  incidentId: string,
  newStatus: IncidentStatus,
  userId: string,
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

  if (incident.status === newStatus) {
    throw new HttpError(
      409,
      "STATUS_ALREADY_SET",
      "Issue already has that status",
    );
  }

  const allowed = allowedTransitions[incident.status];

  if (!allowed.includes(newStatus)) {
    throw new HttpError(
      409,
      "INVALID_STATUS_TRANSITION",
      `Invalid status transition from ${incident.status} to ${newStatus}`,
    );
  }

  const resolvedAt = newStatus === "RESOLVED" ? new Date() : null;

  const updatedIncident = await prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, workspaceId);
    if (
      newStatus === "RESOLVED" &&
      (await tx.issueTask.count({ where: { incidentId, done: false } }))
    )
      throw new HttpError(
        409,
        "OPEN_TASKS",
        "Complete or remove the outstanding tasks before resolving this issue.",
      );
    const changed = await tx.incident.updateMany({
      where: {
        id: incidentId,
        workspaceId,
        status: incident.status,
      },
      data: {
        status: newStatus,
        resolvedAt,
      },
    });

    if (changed.count !== 1)
      throw new HttpError(
        409,
        "INCIDENT_CHANGED",
        "The issue changed during this action. Refresh and try again.",
      );
    const updatedIncident = await tx.incident.findUniqueOrThrow({
      where: { id: incidentId },
    });

    await tx.incidentEvent.create({
      data: {
        type: newStatus === "RESOLVED" ? "RESOLVED" : "STATUS_CHANGED",
        message: `Status changed from ${incident.status} to ${newStatus}`,
        incidentId,
        userId,
      },
    });

    return updatedIncident;
  });

  const payload = {
    workspaceId,
    incidentId,
    incident: updatedIncident,
    userId,
    status: newStatus,
  };

  if (newStatus === "RESOLVED") {
    publishIncidentResolved(payload);
  } else {
    publishIncidentStatusChanged(payload);
  }

  return updatedIncident;
};

// Reopening is intentionally separate from ordinary forward workflow transitions.
// Only RESOLVED incidents can be reopened, and every reopen is audited.
export const reopenIncident = async (
  incidentId: string,
  userId: string,
  workspaceId: string,
) => {
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId, workspaceId },
  });

  if (!incident) {
    throw new HttpError(404, "INCIDENT_NOT_FOUND", "Issue not found");
  }
  if (incident.status !== "RESOLVED") {
    throw new HttpError(
      409,
      "INCIDENT_NOT_RESOLVED",
      "Only resolved issues can be reopened",
    );
  }

  const updatedIncident = await prisma.$transaction(async (tx) => {
    const changed = await tx.incident.updateMany({
      where: { id: incidentId, workspaceId, status: "RESOLVED" },
      data: { status: "OPEN", resolvedAt: null },
    });
    if (changed.count !== 1)
      throw new HttpError(
        409,
        "INCIDENT_CHANGED",
        "The issue was already changed. Refresh and try again.",
      );
    const updated = await tx.incident.findUniqueOrThrow({
      where: { id: incidentId },
    });
    await tx.incidentEvent.create({
      data: {
        type: "STATUS_CHANGED",
        message: "Issue reopened: status changed from RESOLVED to OPEN",
        incidentId,
        userId,
      },
    });
    return updated;
  });

  publishIncidentStatusChanged({
    workspaceId,
    incidentId,
    incident: updatedIncident,
    userId,
    status: "OPEN",
  });
  return updatedIncident;
};

// ASSIGN INCIDENT
export const assignIncident = async (
  incidentId: string,
  userId: string,
  assignedBy: string,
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

  const member = await prisma.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId } },
    include: { user: true },
  });
  const user = member?.user;

  if (!user) {
    throw new HttpError(404, "USER_NOT_FOUND", "User not found");
  }

  if (member!.role === "VIEWER")
    throw new HttpError(
      409,
      "INVALID_ASSIGNEE",
      "Assign issues to an admin or responder who can act on them.",
    );

  const result = await prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, workspaceId);
    const current = await tx.workspaceMember.findUnique({
      where: { workspaceId_userId: { workspaceId, userId } },
    });
    if (!current || current.role === "VIEWER")
      throw new HttpError(
        409,
        "INVALID_ASSIGNEE",
        "Choose an admin or responder in this workspace.",
      );
    const updatedIncident = await tx.incident.update({
      where: {
        id: incidentId,
        workspaceId,
      },

      data: {
        assignedTo: {
          connect: {
            id: userId,
          },
        },
      },
      include: {
        assignedTo: {
          select: {
            id: true,
            name: true,
            email: true,
            role: true,
          },
        },
      },
    });

    await tx.incidentEvent.create({
      data: {
        type: "ASSIGNED",
        message: `Issue assigned to ${user.name}`,
        incidentId,
        userId: assignedBy,
      },
    });
    const notification = current.notifyAssignments
      ? await createNotification(
          {
            type: "INCIDENT_ASSIGNED",
            message: `Issue assigned to ${user.name}`,
            userId,
            incidentId,
            workspaceId,
          },
          tx,
        )
      : null;

    return { updatedIncident, notification };
  });

  if (isEmailDeliveryEnabled() && result.notification) {
    try {
      await enqueueNotificationEmail({
        notificationId: result.notification.id,
        recipientEmail: user.email,
        recipientName: user.name,
        subject: "You have been assigned an issue",
        text: `You have been assigned to issue ${result.updatedIncident.title}.`,
      });
    } catch (error) {
      logger.error(
        { err: error, incidentId, notificationId: result.notification.id },
        "Could not enqueue assignment email",
      );
    }
  }

  publishIncidentAssigned({
    workspaceId,
    incidentId,
    incident: result.updatedIncident,
    userId: assignedBy,
    assignedToId: userId,
  });

  return result.updatedIncident;
};

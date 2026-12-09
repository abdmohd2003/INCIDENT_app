import { prisma } from "../lib/prisma.js";
import { Prisma } from "@prisma/client";
import { createNotification } from "./notification.service.js";
import { enqueueNotificationEmail } from "../queues/notification.queue.js";
import { publishIncidentAssigned, publishIncidentCreated, publishIncidentResolved, publishIncidentStatusChanged, publishIncidentUpdated } from "../realtime/publisher.js";
import { isEmailDeliveryEnabled } from "./email.service.js";
import { logger } from "../lib/logger.js";
import { HttpError } from "../lib/http-error.js";

type IncidentStatus =
  | "OPEN"
  | "INVESTIGATING"
  | "MITIGATING"
  | "RESOLVING"
  | "RESOLVED";

type IncidentSeverity =
  | "SEV1"
  | "SEV2"
  | "SEV3"
  | "SEV4";

type NotificationType =
  | "INCIDENT_ASSIGNED"
  | "INCIDENT_STATUS_CHANGED"
  | "INCIDENT_COMMENT_ADDED"
  | "INCIDENT_UPDATED";

const allowedTransitions: Record<
  IncidentStatus,
  readonly IncidentStatus[]
> = {
  OPEN: ["INVESTIGATING"],
  INVESTIGATING: ["MITIGATING"],
  MITIGATING: ["RESOLVING"],
  RESOLVING: ["RESOLVED"],
  RESOLVED: [],
};

// CREATE INCIDENT
export const createIncident = async (
  userId: string,
  data: {
    title: string;
    description?: string;
    severity?: IncidentSeverity;
  },
) => {
  const incident = await prisma.$transaction(async (tx) => {
    const incident = await tx.incident.create({
      data: {
        title: data.title,
        description: data.description,
        severity: data.severity,
        createdBy: {
          connect: {
            id: userId,
          },
        },
      },
    });

    await tx.incidentEvent.create({
      data: {
        type: "CREATED",
        message: "Incident created",
        incidentId: incident.id,
        userId,
      },
    });

    return incident;
  });

  publishIncidentCreated({ incidentId: incident.id, incident, userId });
  return incident;
};


export const getIncidents = async ({
  page = 1,
  limit = 10,
  search,
  severity,
  status,
  assigneeId,
  sortBy = "createdAt",
  sortOrder = "desc",
}: {
  page?: number;
  limit?: number;
  search?: string;
  severity?: "SEV1" | "SEV2" | "SEV3" | "SEV4";
  status?:
    | "OPEN"
    | "INVESTIGATING"
    | "MITIGATING"
    | "RESOLVING"
    | "RESOLVED";
  assigneeId?: string;
  sortBy?:
    | "createdAt"
    | "updatedAt"
    | "title"
    | "severity"
    | "status";
  sortOrder?: "asc" | "desc";
}) => {
  const safePage = Math.max(1, page);
  const safeLimit = Math.min(Math.max(1, limit), 100);

  const skip = (safePage - 1) * safeLimit;

  const where: Prisma.IncidentWhereInput = {};

  if (search) {
    where.OR = [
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
export const getIncidentById = async (id: string) => {
  return prisma.incident.findUnique({
    where: {
      id,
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
) => {
  const incident = await prisma.$transaction(async (tx) => {
    const incident = await tx.incident.update({
      where: { id },
      data,
    });

    await tx.incidentEvent.create({
      data: {
        type: "UPDATED",
        message: "Incident details updated",
        incidentId: id,
        userId,
      },
    });

    return incident;
  });

  publishIncidentUpdated({ incidentId: incident.id, incident, userId });
  return incident;
};

// CHANGE INCIDENT STATUS
export const transitionIncidentStatus = async (
  incidentId: string,
  newStatus: IncidentStatus,
  userId: string,
) => {
  const incident = await prisma.incident.findUnique({
    where: {
      id: incidentId,
    },
  });

  if (!incident) {
    throw new HttpError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }

  if (incident.status === newStatus) {
    throw new HttpError(409, "STATUS_ALREADY_SET", "Incident already has that status");
  }

  const allowed = allowedTransitions[incident.status];

  if (!allowed.includes(newStatus)) {
    throw new HttpError(
      409,
      "INVALID_STATUS_TRANSITION",
      `Invalid status transition from ${incident.status} to ${newStatus}`,
    );
  }

  const resolvedAt =
    newStatus === "RESOLVED"
      ? new Date()
      : null;

  const updatedIncident = await prisma.$transaction(async (tx) => {
    const changed = await tx.incident.updateMany({
      where: {
        id: incidentId,
        status: incident.status,
      },
      data: {
        status: newStatus,
        resolvedAt,
      },
    });

    if (changed.count !== 1) throw new HttpError(409, "INCIDENT_CHANGED", "The incident changed during this action. Refresh and try again.");
    const updatedIncident = await tx.incident.findUniqueOrThrow({ where: { id: incidentId } });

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
export const reopenIncident = async (incidentId: string, userId: string) => {
  const incident = await prisma.incident.findUnique({ where: { id: incidentId } });

  if (!incident) {
    throw new HttpError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }
  if (incident.status !== "RESOLVED") {
    throw new HttpError(409, "INCIDENT_NOT_RESOLVED", "Only resolved incidents can be reopened");
  }

  const updatedIncident = await prisma.$transaction(async (tx) => {
    const changed = await tx.incident.updateMany({
      where: { id: incidentId, status: "RESOLVED" },
      data: { status: "OPEN", resolvedAt: null },
    });
    if (changed.count !== 1) throw new HttpError(409, "INCIDENT_CHANGED", "The incident was already changed. Refresh and try again.");
    const updated = await tx.incident.findUniqueOrThrow({ where: { id: incidentId } });
    await tx.incidentEvent.create({
      data: {
        type: "STATUS_CHANGED",
        message: "Incident reopened: status changed from RESOLVED to OPEN",
        incidentId,
        userId,
      },
    });
    return updated;
  });

  publishIncidentStatusChanged({ incidentId, incident: updatedIncident, userId, status: "OPEN" });
  return updatedIncident;
};

// ASSIGN INCIDENT
export const assignIncident = async (
  incidentId: string,
  userId: string,
  assignedBy: string,
) => {
  const incident = await prisma.incident.findUnique({
    where: {
      id: incidentId,
    },
  });

  if (!incident) {
    throw new HttpError(404, "INCIDENT_NOT_FOUND", "Incident not found");
  }

  const user = await prisma.user.findUnique({
    where: {
      id: userId,
    },
  });

  if (!user) {
    throw new HttpError(404, "USER_NOT_FOUND", "User not found");
  }

  if (user.role === "VIEWER") throw new HttpError(409, "INVALID_ASSIGNEE", "Assign incidents to an admin or responder who can act on them.");

  const result = await prisma.$transaction(async (tx) => {
    const updatedIncident = await tx.incident.update({
      where: {
        id: incidentId,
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
        message: `Incident assigned to ${user.name}`,
        incidentId,
        userId: assignedBy,
      },
    });
    const notification = await createNotification(
      {
        type: "INCIDENT_ASSIGNED",
        message: `Incident assigned to ${user.name}`,
        userId,
        incidentId,
      },
      tx,
    );

    return { updatedIncident, notification };
  });

  if (isEmailDeliveryEnabled()) {
    try {
      await enqueueNotificationEmail({
        notificationId: result.notification.id,
        recipientEmail: user.email,
        recipientName: user.name,
        subject: "You have been assigned an incident",
        text: `You have been assigned to incident ${result.updatedIncident.title}.`,
      });
    } catch (error) {
      logger.error(
        { err: error, incidentId, notificationId: result.notification.id },
        "Could not enqueue assignment email",
      );
    }
  }

  publishIncidentAssigned({
    incidentId,
    incident: result.updatedIncident,
    userId: assignedBy,
    assignedToId: userId,
  });

  return result.updatedIncident;
};

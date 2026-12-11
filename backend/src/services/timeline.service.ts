import { prisma } from "../lib/prisma.js";
import { HttpError } from "../lib/http-error.js";

export const getIncidentEvents = async (incidentId: string, workspaceId: string) => {
  if (!await prisma.incident.findUnique({ where: { id: incidentId, workspaceId }, select: { id: true } })) throw new HttpError(404, "INCIDENT_NOT_FOUND", "Issue not found");
  return prisma.incidentEvent.findMany({
    where: { incidentId, incident: { workspaceId } },
    include: {
      user: {
        select: {
          id: true,
          name: true,
          email: true,
        },
      },
    },
    orderBy: { createdAt: "asc" },
  });
};

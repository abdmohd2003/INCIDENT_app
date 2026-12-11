import { prisma } from "../lib/prisma.js";

const severities = ["SEV1", "SEV2", "SEV3", "SEV4"] as const;
const statuses = ["OPEN", "INVESTIGATING", "MITIGATING", "RESOLVING", "RESOLVED"] as const;

export const getDashboardStats = async (workspaceId: string) => {
  const now = new Date();
  const dailyStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 13));
  const resolvedStart = new Date(now.getTime() - 7 * 86_400_000);
  // Aggregate in PostgreSQL rather than loading unbounded histories into API memory.
  const [groups, [metrics], days, topActive, recentActivity] = await Promise.all([
    prisma.incident.groupBy({ where: { workspaceId }, by: ["severity", "status"], _count: { _all: true } }),
    prisma.$queryRaw<{ resolved7d: number; mttrMinutes: number | null }[]>`
      SELECT COUNT(*) FILTER (WHERE "resolvedAt" >= ${resolvedStart})::int AS "resolved7d",
        AVG(EXTRACT(EPOCH FROM ("resolvedAt" - "createdAt")) / 60)
          FILTER (WHERE "resolvedAt" >= "createdAt")::double precision AS "mttrMinutes"
      FROM "Incident" WHERE "workspaceId" = ${workspaceId} AND status = 'RESOLVED' AND "resolvedAt" IS NOT NULL
    `,
    prisma.$queryRaw<{ day: Date; count: number }[]>`
      SELECT date_trunc('day', "createdAt") AS day, COUNT(*)::int AS count
      FROM "Incident" WHERE "workspaceId" = ${workspaceId} AND "createdAt" >= ${dailyStart}
      GROUP BY day ORDER BY day
    `,
    prisma.incident.findMany({
      where: { workspaceId, status: { not: "RESOLVED" } },
      orderBy: [{ severity: "asc" }, { createdAt: "desc" }], take: 5,
      include: { assignedTo: { select: { id: true, name: true, email: true } } },
    }),
    prisma.incidentEvent.findMany({
      where: { incident: { workspaceId } },
      orderBy: { createdAt: "desc" }, take: 8,
      include: { user: { select: { id: true, name: true, email: true } }, incident: { select: { id: true, title: true } } },
    }),
  ]);
  const severityCounts = new Map<string, number>();
  const statusCounts = new Map<string, number>();
  let active = 0;
  let sev1Open = 0;
  for (const group of groups) {
    severityCounts.set(group.severity, (severityCounts.get(group.severity) ?? 0) + group._count._all);
    statusCounts.set(group.status, (statusCounts.get(group.status) ?? 0) + group._count._all);
    if (group.status !== "RESOLVED") {
      active += group._count._all;
      if (group.severity === "SEV1") sev1Open += group._count._all;
    }
  }
  const dailyCounts = new Map(days.map(({ day, count }) => [day.toISOString().slice(0, 10), count]));
  return {
    bySeverity: severities.map((severity) => ({ severity, count: severityCounts.get(severity) ?? 0 })),
    byStatus: statuses.map((status) => ({ status, count: statusCounts.get(status) ?? 0 })),
    active, sev1Open, resolved7d: metrics?.resolved7d ?? 0, mttrMinutes: metrics?.mttrMinutes ?? null,
    daily: Array.from({ length: 14 }, (_, index) => {
      const date = new Date(dailyStart.getTime() + index * 86_400_000).toISOString().slice(0, 10);
      return { date, count: dailyCounts.get(date) ?? 0 };
    }), topActive, recentActivity,
  };
};

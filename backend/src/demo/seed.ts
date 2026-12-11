import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import type { PrismaClient, IncidentStatus, IncidentSeverity } from "@prisma/client";
import { DEMO_VIEWER_ID, DEMO_INCIDENT_ID, DEMO_WORKSPACE_ID } from "./constants.js";
import { assertDemoDataset } from "./dataset.js";

const id = (number: number) => `c${String(number).padStart(24, "0")}`;
export async function seedDemo(db: PrismaClient, now = new Date()) {
  await assertDemoDataset(db);
  const at = (minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000);
  const users = [
    { id: DEMO_VIEWER_ID, name: "Demo visitor", email: "visitor@signal.example", role: "VIEWER" as const },
    { id: id(2), name: "Alex Morgan", email: "alex@signal.example", role: "ADMIN" as const },
    { id: id(3), name: "Sam Chen", email: "sam@signal.example", role: "RESPONDER" as const },
    { id: id(4), name: "Jordan Ellis", email: "jordan@signal.example", role: "RESPONDER" as const },
  ];
  const existing = await db.user.findMany({ where: { id: { in: users.map((user) => user.id) } } });
  if (existing.some((user) => !users.some((fixture) => fixture.id === user.id && fixture.email === user.email))) {
    throw new Error("Reserved demo IDs already belong to other accounts; use a dedicated demo database.");
  }
  const passwordHash = await bcrypt.hash(randomBytes(32).toString("hex"), 10);
  const fixtures: { title: string; severity: IncidentSeverity; status: IncidentStatus; age: number; duration?: number }[] = [
    { title: "Checkout errors after payment service release", severity: "SEV1", status: "RESOLVED", age: 180, duration: 47 },
    { title: "Search indexing queue falling behind", severity: "SEV2", status: "INVESTIGATING", age: 36 },
    { title: "Elevated latency on the public API", severity: "SEV1", status: "MITIGATING", age: 58 },
    { title: "Delayed order confirmation emails", severity: "SEV3", status: "OPEN", age: 20 },
    { title: "Intermittent session refresh failures", severity: "SEV2", status: "RESOLVED", age: 1500, duration: 34 },
    { title: "Inventory synchronization lag", severity: "SEV3", status: "RESOLVED", age: 2900, duration: 62 },
    { title: "Product image cache misses", severity: "SEV4", status: "RESOLVED", age: 4400, duration: 26 },
    { title: "Slow database queries on reports", severity: "SEV2", status: "RESOLVED", age: 5900, duration: 81 },
    { title: "Webhook retries for shipping updates", severity: "SEV3", status: "RESOLVING", age: 110 },
    { title: "Deployment health check timeouts", severity: "SEV2", status: "RESOLVED", age: 10100, duration: 42 },
    { title: "Stale prices in the catalog cache", severity: "SEV3", status: "RESOLVED", age: 13200, duration: 55 },
    { title: "Analytics export delayed", severity: "SEV4", status: "RESOLVED", age: 17300, duration: 18 },
  ];
  await db.$transaction(async (tx) => {
    await tx.workspace.upsert({ where: { id: DEMO_WORKSPACE_ID }, create: { id: DEMO_WORKSPACE_ID, name: "Commerce workspace", isDemo: true }, update: { name: "Commerce workspace", isDemo: true } });
    for (const user of users) {
      await tx.user.upsert({ where: { id: user.id }, create: { ...user, passwordHash }, update: { ...user, passwordHash } });
      await tx.workspaceMember.upsert({ where: { workspaceId_userId: { workspaceId: DEMO_WORKSPACE_ID, userId: user.id } }, create: { workspaceId: DEMO_WORKSPACE_ID, userId: user.id, role: user.role }, update: { role: user.role } });
    }
    for (const [index, fixture] of fixtures.entries()) {
      const incidentId = id(101 + index);
      const data = {
        title: fixture.title, workspaceId: DEMO_WORKSPACE_ID,
        description: index === 0
          ? "Checkout error rate reached 18% immediately after payment service v2.8.1 was deployed. Responders correlated the change, rolled back the release, and verified recovery. This is a fictional issue for the guided demo."
          : "Fictional issue in the Signal commerce platform. The team is tracking impact, investigating contributing factors, and recording response decisions here.",
        severity: fixture.severity, status: fixture.status,
        createdById: id(2), assignedToId: index % 2 ? id(4) : id(3),
        createdAt: at(fixture.age),
        updatedAt: fixture.duration ? at(fixture.age - fixture.duration) : at(4 + index),
        resolvedAt: fixture.duration ? at(fixture.age - fixture.duration) : null,
      };
      await tx.incident.upsert({ where: { id: incidentId }, create: { id: incidentId, ...data }, update: data });
      await tx.incidentEvent.upsert({
        where: { id: id(1001 + index) },
        create: { id: id(1001 + index), incidentId, type: "CREATED", message: "Issue declared and impact assessment started", userId: id(2), createdAt: at(fixture.age) },
        update: { createdAt: at(fixture.age) },
      });
    }
    const events = [
      { offset: 178, type: "ASSIGNED" as const, message: "Sam Chen assigned as issue responder", userId: id(2) },
      { offset: 175, type: "STATUS_CHANGED" as const, message: "Investigation started: checkout error rate at 18%", userId: id(3) },
      { offset: 166, type: "COMMENT_ADDED" as const, message: "Correlated errors with payment service v2.8.1 deployment", userId: id(4) },
      { offset: 160, type: "STATUS_CHANGED" as const, message: "Mitigation started: rollback approved", userId: id(3) },
      { offset: 148, type: "STATUS_CHANGED" as const, message: "Rollback complete; monitoring recovery", userId: id(3) },
      { offset: 133, type: "RESOLVED" as const, message: "Resolved after 47 minutes; checkout errors returned to baseline", userId: id(3) },
    ];
    for (const [index, event] of events.entries()) {
      const data = { incidentId: DEMO_INCIDENT_ID, type: event.type, message: event.message, userId: event.userId, createdAt: at(event.offset) };
      await tx.incidentEvent.upsert({ where: { id: id(2001 + index) }, create: { id: id(2001 + index), ...data }, update: data });
    }
    for (const [index, content] of [
      "Error spike aligns with the v2.8.1 release. No database saturation observed; comparing payment timeout configuration.",
      "The new timeout is shorter than the provider p95. Rolling back the release while we prepare a tested configuration fix.",
      "Checkout success rate is back to baseline. Follow-up: add provider latency to the release validation checklist.",
    ].entries()) {
      const data = { incidentId: DEMO_INCIDENT_ID, userId: index % 2 ? id(4) : id(3), content, createdAt: at(166 - index * 15) };
      await tx.incidentComment.upsert({ where: { id: id(3001 + index) }, create: { id: id(3001 + index), ...data }, update: data });
    }
    for (const [index, message] of [
      "Checkout errors resolved after the payment service rollback.",
      "Sam added a response note to the checkout issue.",
      "Public API latency is being mitigated by the response team.",
    ].entries()) {
      const data = { workspaceId: DEMO_WORKSPACE_ID, userId: DEMO_VIEWER_ID, incidentId: index === 2 ? id(103) : DEMO_INCIDENT_ID,
        type: index === 1 ? "INCIDENT_COMMENT_ADDED" as const : "INCIDENT_STATUS_CHANGED" as const,
        message, isRead: index === 2, createdAt: at(8 + index * 12) };
      await tx.notification.upsert({ where: { id: id(4001 + index) }, create: { id: id(4001 + index), ...data }, update: data });
    }
  }, { timeout: 20_000 });
  return { users: users.length, incidents: fixtures.length, scenarioId: DEMO_INCIDENT_ID };
}

import { createHash, randomBytes } from "node:crypto";
import type { Prisma, Role } from "@prisma/client";
import { prisma } from "../lib/prisma.js";
import { HttpError } from "../lib/http-error.js";
import { createSession } from "./session.service.js";
import { disconnectSession } from "../realtime/socket.js";
import { publishIncidentUpdated } from "../realtime/publisher.js";

export const hashInvite = (token: string) =>
  createHash("sha256").update(token).digest("hex");
export async function lockWorkspace(
  tx: Prisma.TransactionClient,
  workspaceId: string,
) {
  await tx.$queryRaw`SELECT id FROM "Workspace" WHERE id = ${workspaceId} FOR UPDATE`;
}
export async function requireWorkspaceAdmin(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  actorId: string,
) {
  const actor = await tx.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId, userId: actorId } },
  });
  if (actor?.role !== "ADMIN")
    throw new HttpError(
      403,
      "FORBIDDEN",
      "Only a workspace admin can change team access.",
    );
}

export async function listWorkspaces(userId: string) {
  const members = await prisma.workspaceMember.findMany({
    where: { userId },
    include: {
      workspace: { select: { id: true, name: true, createdAt: true } },
    },
    orderBy: { createdAt: "asc" },
  });
  return members.map(({ workspace, role }) => ({ ...workspace, role }));
}

export async function createWorkspace(userId: string, name: string) {
  return prisma.$transaction(async (tx) => {
    // Serialize per-user workspace creation, including concurrent requests.
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
    if ((await tx.workspaceMember.count({ where: { userId } })) >= 10)
      throw new HttpError(
        409,
        "WORKSPACE_LIMIT",
        "An account can belong to up to 10 workspaces.",
      );
    return tx.workspace.create({
      data: { name, members: { create: { userId, role: "ADMIN" } } },
      select: { id: true, name: true },
    });
  });
}

export async function switchWorkspace(
  userId: string,
  oldSessionId: string,
  workspaceId: string,
) {
  const session = await createSession(userId, false, workspaceId);
  await prisma.authSession.deleteMany({ where: { id: oldSessionId, userId } });
  disconnectSession(oldSessionId);
  return session;
}

export async function inviteMember(
  workspaceId: string,
  email: string,
  role: Role,
  actorId: string,
) {
  const token = randomBytes(32).toString("base64url");
  const normalized = email.trim().toLowerCase();
  const expiresAt = new Date(Date.now() + 7 * 86_400_000);
  const invitation = await prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, workspaceId);
    await requireWorkspaceAdmin(tx, workspaceId, actorId);
    if (
      await tx.workspaceMember.count({
        where: { workspaceId, user: { email: normalized } },
      })
    )
      throw new HttpError(
        409,
        "ALREADY_A_MEMBER",
        "This person is already a workspace member.",
      );
    if (
      (await tx.workspaceInvite.count({
        where: { workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } },
      })) >= 100
    )
      throw new HttpError(
        409,
        "INVITATION_LIMIT",
        "Revoke an invitation before creating another.",
      );
    await tx.workspaceInvite.deleteMany({
      where: { workspaceId, email: normalized, acceptedAt: null },
    });
    return tx.workspaceInvite.create({
      data: {
        workspaceId,
        email: normalized,
        role,
        tokenHash: hashInvite(token),
        expiresAt,
      },
      select: { id: true, email: true, role: true, expiresAt: true },
    });
  });
  // The fragment is never sent in HTTP URLs or referrers. Only a hash is stored.
  return { ...invitation, joinPath: `/join#${token}` };
}

export async function consumeInvitation(
  tx: Prisma.TransactionClient,
  token: string,
  email: string,
  userId: string,
) {
  const invite = await tx.workspaceInvite.findUnique({
    where: { tokenHash: hashInvite(token) },
  });
  if (
    !invite ||
    invite.acceptedAt ||
    invite.expiresAt <= new Date() ||
    invite.email !== email.trim().toLowerCase()
  )
    throw new HttpError(
      400,
      "INVALID_INVITATION",
      "This invitation is invalid, expired, or belongs to a different email address.",
    );
  await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${userId} FOR UPDATE`;
  const existing = await tx.workspaceMember.findUnique({
    where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId } },
  });
  if (
    !existing &&
    (await tx.workspaceMember.count({ where: { userId } })) >= 10
  )
    throw new HttpError(
      409,
      "WORKSPACE_LIMIT",
      "An account can belong to up to 10 workspaces.",
    );
  await lockWorkspace(tx, invite.workspaceId);
  if (
    (await tx.workspaceMember.count({
      where: { workspaceId: invite.workspaceId },
    })) >= 100
  )
    throw new HttpError(
      409,
      "MEMBER_LIMIT",
      "This workspace has reached its 100-member limit.",
    );
  const claimed = await tx.workspaceInvite.updateMany({
    where: { id: invite.id, acceptedAt: null, expiresAt: { gt: new Date() } },
    data: { acceptedAt: new Date() },
  });
  if (claimed.count !== 1)
    throw new HttpError(
      400,
      "INVALID_INVITATION",
      "This invitation has already been used.",
    );
  await tx.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: invite.workspaceId, userId } },
    create: { workspaceId: invite.workspaceId, userId, role: invite.role },
    update: {},
  });
  return invite.workspaceId;
}

export async function acceptInvitation(
  userId: string,
  sessionId: string,
  token: string,
) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    select: { email: true },
  });
  const workspaceId = await prisma.$transaction((tx) =>
    consumeInvitation(tx, token, user.email, userId),
  );
  return switchWorkspace(userId, sessionId, workspaceId);
}

export async function changeMember(
  workspaceId: string,
  userId: string,
  role: Role | null,
  actorId: string,
) {
  const result = await prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, workspaceId);
    await requireWorkspaceAdmin(tx, workspaceId, actorId);
    const where = { workspaceId_userId: { workspaceId, userId } };
    const member = await tx.workspaceMember.findUnique({ where });
    if (!member)
      throw new HttpError(
        404,
        "MEMBER_NOT_FOUND",
        "Workspace member not found.",
      );
    if (
      member.role === "ADMIN" &&
      role !== "ADMIN" &&
      (await tx.workspaceMember.count({
        where: { workspaceId, role: "ADMIN" },
      })) <= 1
    )
      throw new HttpError(
        409,
        "LAST_ADMIN",
        "Keep at least one admin in this workspace.",
      );
    if (member.role === role) return { sessions: [], changedIssues: [] };
    const sessions = await tx.authSession.findMany({
      where: { workspaceId, userId },
      select: { id: true },
    });
    let changedIssues: { id: string }[] = [];
    if (role === null || role === "VIEWER") {
      await tx.issueTask.updateMany({
        where: { assignedToId: userId, incident: { workspaceId } },
        data: { assignedToId: null },
      });
      const assigned = await tx.incident.findMany({
        where: { workspaceId, assignedToId: userId },
        select: { id: true },
      });
      changedIssues = assigned;
      await tx.incident.updateMany({
        where: { workspaceId, assignedToId: userId },
        data: { assignedToId: null },
      });
      if (assigned.length)
        await tx.incidentEvent.createMany({
          data: assigned.map(({ id }) => ({
            incidentId: id,
            userId: actorId,
            type: "UNASSIGNED" as const,
            message: "Issue unassigned after a workspace membership change",
          })),
        });
    }
    if (role === null) await tx.workspaceMember.delete({ where });
    else {
      await tx.workspaceMember.update({ where, data: { role } });
      await tx.authSession.deleteMany({ where: { workspaceId, userId } });
    }
    return { sessions, changedIssues };
  });
  for (const session of result.sessions) disconnectSession(session.id);
  for (const issue of result.changedIssues)
    publishIncidentUpdated({
      workspaceId,
      incidentId: issue.id,
      userId: actorId,
    });
}

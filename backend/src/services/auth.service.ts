import bcrypt from "bcrypt";
import { prisma } from "../lib/prisma.js";
import { createSession } from "./session.service.js";
import { HttpError } from "../lib/http-error.js";
import { env } from "../config/env.js";
import { DEMO_VIEWER_ID } from "../demo/constants.js";
import { assertDemoDataset } from "../demo/dataset.js";
import { consumeInvitation } from "./workspace.service.js";

export async function registerUser(name: string, email: string, password: string, options: { workspaceName?: string; inviteToken?: string } = {}) {
  if (env.DEMO_MODE || (!env.REGISTRATION_ENABLED && !options.inviteToken)) {
    throw new HttpError(403, "REGISTRATION_DISABLED", "Account creation requires a workspace invitation.");
  }
  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existingUser) throw new HttpError(409, "USER_ALREADY_EXISTS", "An account with this email already exists");
  const passwordHash = await bcrypt.hash(password, 12);
  const { user, workspaceId } = await prisma.$transaction(async (tx) => {
    // Global User.role is retained for old data only; membership controls access.
    const user = await tx.user.create({ data: { name, email: normalizedEmail, passwordHash, role: "VIEWER" } });
    const workspaceId = options.inviteToken ? await consumeInvitation(tx, options.inviteToken, normalizedEmail, user.id)
      : (await tx.workspace.create({ data: { name: options.workspaceName ?? `${name}'s workspace`, members: { create: { userId: user.id, role: "ADMIN" } } } })).id;
    return { user, workspaceId };
  });
  return createSession(user.id, false, workspaceId);
}

export async function loginUser(email: string, password: string) {
  if (env.DEMO_MODE) throw new HttpError(403, "LOGIN_DISABLED", "Use Explore demo to enter this fictional workspace.");
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }
  // An existing account removed from its last team can still sign in and accept
  // another invitation, without recovering access to the team that removed it.
  const workspaceId = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "User" WHERE id = ${user.id} FOR UPDATE`;
    const membership = await tx.workspaceMember.findFirst({ where: { userId: user.id }, orderBy: { createdAt: "asc" } });
    return membership?.workspaceId ?? (await tx.workspace.create({ data: { name: `${user.name}'s workspace`, members: { create: { userId: user.id, role: "ADMIN" } } } })).id;
  });
  return createSession(user.id, false, workspaceId);
}

export async function enterDemo() {
  if (!env.DEMO_MODE) throw new HttpError(404, "DEMO_DISABLED", "The public demo is not enabled.");
  await assertDemoDataset(prisma);
  const user = await prisma.user.findUnique({ where: { id: DEMO_VIEWER_ID } });
  if (!user || user.role !== "VIEWER" || user.email !== "visitor@signal.example") {
    throw new HttpError(503, "DEMO_NOT_READY", "The demo is being prepared. Please try again shortly.");
  }
  return createSession(user.id, true);
}

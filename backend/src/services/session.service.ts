import { createHash, randomBytes } from "node:crypto";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { HttpError } from "../lib/http-error.js";
import { rateLimitRedis, redisPrefix } from "../lib/redis.js";
import { DEMO_VIEWER_ID } from "../demo/constants.js";
import { assertDemoDataset } from "../demo/dataset.js";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");
const userSelect = { id: true, name: true, email: true, role: true } as const;

export async function createSession(userId: string, isDemo = false, workspaceId?: string) {
  const membership = await prisma.workspaceMember.findFirst({
    where: { userId, ...(workspaceId ? { workspaceId } : {}) },
    include: { workspace: { select: { id: true, name: true } } }, orderBy: { createdAt: "asc" },
  });
  if (!membership) throw new HttpError(403, "WORKSPACE_ACCESS_DENIED", "You do not have access to this workspace.");
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + env.SESSION_TTL_SECONDS * 1000);
  await prisma.authSession.deleteMany({ where: { expiresAt: { lte: new Date() } } });
  const session = await prisma.authSession.create({
    data: { tokenHash: hash(token), userId, workspaceId: membership.workspaceId, isDemo, expiresAt },
    include: { user: { select: userSelect } },
  });
  return { token, user: { ...session.user, role: membership.role }, workspace: membership.workspace, isDemo, expiresAt: expiresAt.toISOString() };
}

export async function findSession(token: unknown) {
  if (typeof token !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(token)) {
    throw new HttpError(401, "INVALID_SESSION", "Your session has expired. Sign in again.");
  }
  const session = await prisma.authSession.findUnique({
    where: { tokenHash: hash(token) }, include: { user: { select: userSelect }, membership: { include: { workspace: { select: { id: true, name: true } } } } },
  });
  if (!session || session.expiresAt.getTime() <= Date.now()) {
    throw new HttpError(401, "INVALID_SESSION", "Your session has expired. Sign in again.");
  }
  if ((!env.DEMO_MODE && session.isDemo) || (env.DEMO_MODE && (!session.isDemo || session.userId !== DEMO_VIEWER_ID || session.membership.role !== "VIEWER"))) {
    throw new HttpError(401, "INVALID_SESSION", "Enter the public demo to continue.");
  }
  if (env.DEMO_MODE) await assertDemoDataset(prisma);
  return { ...session, user: { ...session.user, role: session.membership.role } };
}

export async function createRealtimeTicket(sessionId: string) {
  const ticket = randomBytes(32).toString("base64url");
  await rateLimitRedis.set(`${redisPrefix}:socket-ticket:${hash(ticket)}`, sessionId, "EX", 30);
  return { ticket };
}

export async function consumeRealtimeTicket(ticket: unknown) {
  if (typeof ticket !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(ticket)) throw new Error("A realtime ticket is required");
  const sessionId = await rateLimitRedis.getdel(`${redisPrefix}:socket-ticket:${hash(ticket)}`);
  if (!sessionId) throw new Error("Realtime ticket expired or already used");
  const session = await prisma.authSession.findUnique({
    where: { id: sessionId }, include: { user: { select: userSelect }, membership: true },
  });
  if (!session || session.expiresAt.getTime() <= Date.now()) throw new Error("Session expired");
  if ((!env.DEMO_MODE && session.isDemo) || (env.DEMO_MODE && (!session.isDemo || session.userId !== DEMO_VIEWER_ID || session.membership.role !== "VIEWER"))) {
    throw new Error("Demo session required");
  }
  if (env.DEMO_MODE) await assertDemoDataset(prisma);
  return { ...session, user: { ...session.user, role: session.membership.role } };
}

import bcrypt from "bcrypt";
import { z } from "zod";
import { HttpError } from "../lib/http-error.js";
import {
  requestAccountToken,
  consumeAccountToken,
} from "../services/account.service.js";
import { Router } from "express";
import { register, login } from "../controllers/auth.controller.js";
import { loginRateLimit } from "../middleware/rate-limit.middleware.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import {
  loginBodySchema,
  registerBodySchema,
} from "../validation/incident.validation.js";
import { enterDemo } from "../services/auth.service.js";
import { createRealtimeTicket } from "../services/session.service.js";
import { prisma } from "../lib/prisma.js";
import { disconnectSession } from "../realtime/socket.js";
import { env } from "../config/env.js";

const router = Router();
router.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});
router.get("/config", (_req, res) =>
  res.json({
    demoEnabled: env.DEMO_MODE,
    registrationEnabled: env.REGISTRATION_ENABLED && !env.DEMO_MODE,
    emailEnabled: env.NOTIFICATION_EMAIL_ENABLED,
    aiProvider: env.AI_ENABLED ? env.AI_PROVIDER : null,
  }),
);
router.post(
  "/register",
  loginRateLimit,
  validateBody(registerBodySchema),
  register,
);
router.post("/login", loginRateLimit, validateBody(loginBodySchema), login);
router.post("/demo", loginRateLimit, async (_req, res) => {
  res.status(201).json(await enterDemo());
});
router.get("/session", authenticate, async (req, res) => {
  const session = await prisma.authSession.findUniqueOrThrow({
    where: { id: req.user!.sessionId },
    include: {
      user: { select: { id: true, name: true, email: true } },
      membership: {
        include: { workspace: { select: { id: true, name: true } } },
      },
    },
  });
  res.json({
    user: { ...session.user, role: session.membership.role },
    workspace: session.membership.workspace,
    isDemo: session.isDemo,
    expiresAt: session.expiresAt.toISOString(),
  });
});
router.post("/realtime-ticket", authenticate, async (req, res) => {
  if (env.HOSTING_MODE === "serverless") {
    res
      .status(409)
      .json({ message: "This hosting profile uses periodic refresh." });
    return;
  }
  res.json(await createRealtimeTicket(req.user!.sessionId));
});
router.post("/logout", authenticate, async (req, res) => {
  await prisma.authSession.deleteMany({ where: { id: req.user!.sessionId } });
  disconnectSession(req.user!.sessionId);
  res.json({ success: true });
});
const password = z
  .string()
  .min(12)
  .max(72)
  .refine((v) => Buffer.byteLength(v, "utf8") <= 72);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
router.post(
  "/recovery",
  loginRateLimit,
  validateBody(z.object({ email: z.string().email().max(254) })),
  async (req, res) => {
    await requestAccountToken(req.body.email, "reset");
    res.json({
      message: "If this account exists, a recovery email has been sent.",
    });
  },
);
router.post(
  "/complete-recovery",
  loginRateLimit,
  validateBody(z.object({ token, password })),
  async (req, res) => {
    await consumeAccountToken(req.body.token, "reset", req.body.password);
    res.json({ success: true });
  },
);
router.post(
  "/verify-email",
  loginRateLimit,
  validateBody(z.object({ token })),
  async (req, res) => {
    await consumeAccountToken(req.body.token, "verify");
    res.json({ success: true });
  },
);
router.post(
  "/request-verification",
  authenticate,
  loginRateLimit,
  async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: req.user!.id },
    });
    await requestAccountToken(user.email, "verify");
    res.json({ success: true });
  },
);
router.get("/account", authenticate, async (req, res) => {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: req.user!.id },
    select: { id: true, name: true, email: true, emailVerifiedAt: true },
  });
  const preferences = await prisma.workspaceMember.findUniqueOrThrow({
    where: {
      workspaceId_userId: {
        workspaceId: req.user!.workspaceId,
        userId: req.user!.id,
      },
    },
    select: { notifyComments: true, notifyAssignments: true },
  });
  res.json({ user, preferences, emailEnabled: env.NOTIFICATION_EMAIL_ENABLED });
});
router.patch(
  "/account",
  authenticate,
  validateBody(
    z.object({
      name: z.string().trim().min(1).max(100).optional(),
      notifyComments: z.boolean().optional(),
      notifyAssignments: z.boolean().optional(),
    }),
  ),
  async (req, res) => {
    await prisma.$transaction(async (tx) => {
      if (req.body.name)
        await tx.user.update({
          where: { id: req.user!.id },
          data: { name: req.body.name },
        });
      await tx.workspaceMember.update({
        where: {
          workspaceId_userId: {
            workspaceId: req.user!.workspaceId,
            userId: req.user!.id,
          },
        },
        data: {
          notifyComments: req.body.notifyComments,
          notifyAssignments: req.body.notifyAssignments,
        },
      });
    });
    res.json({ success: true });
  },
);
router.post(
  "/change-password",
  authenticate,
  loginRateLimit,
  validateBody(z.object({ currentPassword: z.string().max(128), password })),
  async (req, res) => {
    const user = await prisma.user.findUniqueOrThrow({
      where: { id: req.user!.id },
    });
    if (!(await bcrypt.compare(req.body.currentPassword, user.passwordHash)))
      throw new HttpError(
        400,
        "INVALID_PASSWORD",
        "Current password is incorrect.",
      );
    const passwordHash = await bcrypt.hash(req.body.password, 12);
    const sessions = await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { passwordHash } });
      const sessions = await tx.authSession.findMany({
        where: { userId: user.id, id: { not: req.user!.sessionId } },
        select: { id: true },
      });
      await tx.authSession.deleteMany({
        where: { userId: user.id, id: { not: req.user!.sessionId } },
      });
      await tx.accountToken.deleteMany({ where: { userId: user.id } });
      return sessions;
    });
    sessions.forEach((s) => disconnectSession(s.id));
    res.json({ success: true });
  },
);
router.get("/sessions", authenticate, async (req, res) => {
  const sessions = await prisma.authSession.findMany({
    where: {
      userId: req.user!.id,
      expiresAt: { gt: new Date() },
      ...(env.DEMO_MODE ? { id: req.user!.sessionId } : {}),
    },
    select: {
      id: true,
      membership: { select: { workspace: { select: { name: true } } } },
      createdAt: true,
      expiresAt: true,
    },
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  res.json({
    sessions: sessions.map(({ membership, ...session }) => ({
      ...session,
      workspace: membership.workspace,
    })),
    currentSessionId: req.user!.sessionId,
  });
});
router.delete("/sessions/:sessionId", authenticate, async (req, res) => {
  const id = String(req.params.sessionId);
  if (id === req.user!.sessionId)
    throw new HttpError(
      409,
      "CURRENT_SESSION",
      "Use Sign out to end your current session.",
    );
  const deleted = await prisma.authSession.deleteMany({
    where: { id, userId: req.user!.id },
  });
  if (!deleted.count)
    throw new HttpError(404, "NOT_FOUND", "Session not found.");
  disconnectSession(id);
  res.json({ success: true });
});
export default router;

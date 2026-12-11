import { Router } from "express";
import { register, login } from "../controllers/auth.controller.js";
import { loginRateLimit } from "../middleware/rate-limit.middleware.js";
import { authenticate } from "../middleware/auth.middleware.js";
import { validateBody } from "../middleware/validate.middleware.js";
import { loginBodySchema, registerBodySchema } from "../validation/incident.validation.js";
import { enterDemo } from "../services/auth.service.js";
import { createRealtimeTicket } from "../services/session.service.js";
import { prisma } from "../lib/prisma.js";
import { disconnectSession } from "../realtime/socket.js";
import { env } from "../config/env.js";

const router = Router();
router.use((_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.get("/config", (_req, res) => res.json({ demoEnabled: env.DEMO_MODE, registrationEnabled: env.REGISTRATION_ENABLED && !env.DEMO_MODE }));
router.post("/register", loginRateLimit, validateBody(registerBodySchema), register);
router.post("/login", loginRateLimit, validateBody(loginBodySchema), login);
router.post("/demo", loginRateLimit, async (_req, res) => { res.status(201).json(await enterDemo()); });
router.get("/session", authenticate, async (req, res) => {
  const session = await prisma.authSession.findUniqueOrThrow({
    where: { id: req.user!.sessionId },
    include: { user: { select: { id: true, name: true, email: true } }, membership: { include: { workspace: { select: { id: true, name: true } } } } },
  });
  res.json({ user: { ...session.user, role: session.membership.role }, workspace: session.membership.workspace, isDemo: session.isDemo, expiresAt: session.expiresAt.toISOString() });
});
router.post("/realtime-ticket", authenticate, async (req, res) => {
  res.json(await createRealtimeTicket(req.user!.sessionId));
});
router.post("/logout", authenticate, async (req, res) => {
  await prisma.authSession.deleteMany({ where: { id: req.user!.sessionId } });
  disconnectSession(req.user!.sessionId);
  res.json({ success: true });
});
export default router;

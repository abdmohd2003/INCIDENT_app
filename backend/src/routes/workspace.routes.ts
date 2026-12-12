import { Router } from "express";
import { z } from "zod";
import { authenticate } from "../middleware/auth.middleware.js";
import { authorize } from "../middleware/role.middleware.js";
import { validateBody, validateParams } from "../middleware/validate.middleware.js";
import { prisma } from "../lib/prisma.js";
import { acceptInvitation, changeMember, createWorkspace, inviteMember, listWorkspaces, switchWorkspace, lockWorkspace, requireWorkspaceAdmin } from "../services/workspace.service.js";
import { HttpError } from "../lib/http-error.js";

const router = Router();
const role = z.enum(["ADMIN", "RESPONDER", "VIEWER"]);
const id = z.object({ id: z.string().cuid() });
const userId = z.object({ userId: z.string().cuid() });
router.use(authenticate, (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); });
router.get("/", async (req, res) => { res.json({ workspaces: await listWorkspaces(req.user!.id) }); });
router.post("/", validateBody(z.object({ name: z.string().trim().min(1).max(100) })), async (req, res) => {
  res.status(201).json(await createWorkspace(req.user!.id, req.body.name));
});
router.post("/:id/switch", validateParams(id), async (req, res) => {
  res.json(await switchWorkspace(req.user!.id, req.user!.sessionId, String(req.params.id)));
});
router.post("/invitations/accept", validateBody(z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })), async (req, res) => {
  res.json(await acceptInvitation(req.user!.id, req.user!.sessionId, req.body.token));
});
router.get("/invitations", authorize("ADMIN"), async (req, res) => {
  res.json({ invitations: await prisma.workspaceInvite.findMany({ where: { workspaceId: req.user!.workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } }, select: { id: true, email: true, role: true, expiresAt: true }, orderBy: { createdAt: "desc" }, take: 100 }) });
});
router.post("/invitations", authorize("ADMIN"), validateBody(z.object({ email: z.string().trim().email().max(254), role })), async (req, res) => {
  res.status(201).json(await inviteMember(req.user!.workspaceId, req.body.email, req.body.role, req.user!.id));
});
router.delete("/invitations/:id", authorize("ADMIN"), validateParams(id), async (req, res) => {
  const deleted = await prisma.$transaction(async (tx) => {
    await lockWorkspace(tx, req.user!.workspaceId);
    await requireWorkspaceAdmin(tx, req.user!.workspaceId, req.user!.id);
    return tx.workspaceInvite.deleteMany({ where: { id: String(req.params.id), workspaceId: req.user!.workspaceId, acceptedAt: null } });
  });
  if (!deleted.count) throw new HttpError(404, "INVITATION_NOT_FOUND", "Invitation not found.");
  res.json({ success: true });
});
router.patch("/members/:userId", authorize("ADMIN"), validateParams(userId), validateBody(z.object({ role })), async (req, res) => {
  await changeMember(req.user!.workspaceId, String(req.params.userId), req.body.role, req.user!.id);
  res.json({ success: true });
});
router.delete("/members/:userId", authorize("ADMIN"), validateParams(userId), async (req, res) => {
  await changeMember(req.user!.workspaceId, String(req.params.userId), null, req.user!.id);
  res.json({ success: true });
});
export default router;

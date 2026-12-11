import type { NextFunction, Request, Response } from "express";
import { findSession } from "../services/session.service.js";
import { HttpError } from "../lib/http-error.js";

export async function authenticate(req: Request, _res: Response, next: NextFunction) {
  const authorization = req.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) {
    return next(new HttpError(401, "AUTHENTICATION_REQUIRED", "Authentication required"));
  }
  try {
    const session = await findSession(authorization.slice(7));
    req.user = { id: session.user.id, role: session.user.role, workspaceId: session.workspaceId, sessionId: session.id, isDemo: session.isDemo };
    next();
  } catch (error) {
    next(error);
  }
}

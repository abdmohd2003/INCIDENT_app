import type { Request, Response, NextFunction } from "express";
import { env } from "../config/env.js";
import { HttpError } from "../lib/http-error.js";

export function protectDemo(req: Request, _res: Response, next: NextFunction) {
  if (!env.DEMO_MODE || req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS") return next();
  const path = req.path.replace(/\/+$/, "");
  const sessionAction = req.method === "POST" && ["/auth/demo", "/auth/logout", "/auth/realtime-ticket"].includes(path);
  const receipt = req.method === "PATCH" && /^\/notifications\/c[a-z0-9]+\/read$/.test(path);
  const explanation = req.method === "POST" && /^\/incidents\/c[a-z0-9]+\/explanation$/.test(path);
  if (sessionAction || receipt || explanation) return next();
  next(new HttpError(403, "DEMO_READ_ONLY", "This public demo is read-only. Issue data is preserved for every visitor."));
}

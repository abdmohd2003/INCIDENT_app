import { timingSafeEqual } from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { env } from "../config/env.js";
import { HttpError } from "../lib/http-error.js";

export function requireProxy(req: Request, _res: Response, next: NextFunction) {
  if (!env.API_PROXY_SECRET) return next();
  const supplied = Buffer.from(req.get("X-Proxy-Secret") ?? "");
  const expected = Buffer.from(env.API_PROXY_SECRET);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return next(new HttpError(403, "PROXY_REQUIRED", "Use the application to access the API."));
  }
  next();
}

import type { NextFunction, Request, Response } from "express";
import { getIncidentExplanation, requestIncidentExplanation } from "../services/explanation.service.js";

export async function getExplanation(req: Request, res: Response, next: NextFunction) {
  try {
    res.setHeader("Cache-Control", "no-store");
    res.json(await getIncidentExplanation(String(req.params.id), req.user!.workspaceId));
  } catch (error) { next(error); }
}

export async function requestExplanation(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await requestIncidentExplanation(String(req.params.id), req.user!.isDemo ? req.user!.sessionId : req.user!.id, req.user!.workspaceId);
    res.setHeader("Cache-Control", "no-store");
    res.status(result.cached ? 200 : 202).json(result);
  } catch (error) { next(error); }
}

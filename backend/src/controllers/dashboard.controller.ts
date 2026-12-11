import type { NextFunction, Request, Response } from "express";
import { getDashboardStats } from "../services/dashboard.service.js";

export const getDashboardStatsController = async (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  try {
    return res.status(200).json(await getDashboardStats(req.user!.workspaceId));
  } catch (error) {
    return next(error);
  }
};

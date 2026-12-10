import type { PrismaClient } from "@prisma/client";
import { DEMO_USER_IDS, DEMO_INCIDENT_IDS } from "./constants.js";
import { HttpError } from "../lib/http-error.js";

export async function assertDemoDataset(db: PrismaClient) {
  const [otherUsers, otherIncidents] = await Promise.all([
    db.user.count({ where: { id: { notIn: DEMO_USER_IDS } } }),
    db.incident.count({ where: { id: { notIn: DEMO_INCIDENT_IDS } } }),
  ]);
  if (otherUsers || otherIncidents) {
    throw new HttpError(503, "DEMO_DATABASE_NOT_ISOLATED", "The public demo requires a dedicated fictional dataset.");
  }
}

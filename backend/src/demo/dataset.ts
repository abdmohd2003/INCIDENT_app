import { Prisma, type PrismaClient } from "@prisma/client";
import { DEMO_USER_IDS, DEMO_INCIDENT_IDS } from "./constants.js";
import { HttpError } from "../lib/http-error.js";

export async function assertDemoDataset(db: PrismaClient) {
  // One database round trip, with early exit, rather than two full COUNT scans per request.
  // Do not cache this guard: newly inserted unrelated data must be rejected immediately.
  const [result] = await db.$queryRaw<{ contaminated: boolean }[]>(Prisma.sql`
    SELECT EXISTS(SELECT 1 FROM "User" WHERE id NOT IN (${Prisma.join(DEMO_USER_IDS)}))
      OR EXISTS(SELECT 1 FROM "Incident" WHERE id NOT IN (${Prisma.join(DEMO_INCIDENT_IDS)})) AS contaminated
  `);
  if (!result || result.contaminated) {
    throw new HttpError(503, "DEMO_DATABASE_NOT_ISOLATED", "The public demo requires a dedicated fictional dataset.");
  }
}

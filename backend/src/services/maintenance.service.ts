import { sendDueReminders } from "./issue-work.service.js";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";

export async function cleanExpiredRecords(now = new Date()) {
  const cutoff = new Date(
    now.getTime() - env.AI_RESULT_RETENTION_DAYS * 86_400_000,
  );
  const [sessions, explanations] = await Promise.all([
    prisma.authSession.deleteMany({ where: { expiresAt: { lte: now } } }),
    prisma.incidentExplanation.deleteMany({
      where: { status: { in: ["READY", "FAILED"] }, updatedAt: { lt: cutoff } },
    }),
    prisma.accountToken.deleteMany({ where: { expiresAt: { lt: now } } }),
    prisma.aIDraft.deleteMany({ where: { updatedAt: { lt: cutoff } } }),
    prisma.integrationDelivery.deleteMany({
      where: { createdAt: { lt: new Date(now.getTime() - 30 * 86_400_000) } },
    }),
    prisma.workspaceInvite.deleteMany({ where: { expiresAt: { lt: now } } }),
  ]);
  return { sessions: sessions.count, explanations: explanations.count };
}

export function startMaintenance() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await cleanExpiredRecords();
    } catch {
      logger.warn(
        "Periodic record cleanup failed; it will retry on the next interval",
      );
    } finally {
      running = false;
    }
  };
  // Small in-process task: no extra scheduler container or always-on worker required.
  let reminding = false;
  const reminders = setInterval(() => {
    if (reminding) return;
    reminding = true;
    void sendDueReminders()
      .catch(() => logger.warn("Due reminders will retry on the next interval"))
      .finally(() => {
        reminding = false;
      });
  }, 60_000);
  reminders.unref();
  const first = setTimeout(() => void run(), 60_000);
  const interval = setInterval(() => void run(), 60 * 60_000);
  first.unref();
  interval.unref();
  return () => {
    clearTimeout(first);
    clearInterval(interval);
    clearInterval(reminders);
  };
}

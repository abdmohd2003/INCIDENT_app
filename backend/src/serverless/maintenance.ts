import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { cleanExpiredRecords } from "../services/maintenance.service.js";
import { sendDueReminders } from "../services/issue-work.service.js";

export async function maintenance() {
  const key = `${env.REDIS_PREFIX}:maintenance`,
    token = crypto.randomUUID(),
    now = new Date();
  const acquired = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(739184273)`;
    const old = await tx.runtimeLease.findUnique({ where: { key } });
    if (old && old.expiresAt > now) return false;
    await tx.runtimeLease.upsert({
      where: { key },
      create: { key, token, expiresAt: new Date(Date.now() + 120_000) },
      update: { token, expiresAt: new Date(Date.now() + 120_000) },
    });
    return true;
  });
  if (!acquired) return;
  try {
    await sendDueReminders();
    await cleanExpiredRecords();
    await prisma.backgroundJob.deleteMany({
      where: {
        status: { in: ["COMPLETED", "FAILED"] },
        updatedAt: { lt: new Date(Date.now() - 7 * 86_400_000) },
      },
    });
    await prisma.budgetWindow.deleteMany({ where: { expiresAt: { lt: now } } });
    await prisma.runtimeLease.deleteMany({ where: { expiresAt: { lt: now } } });
  } finally {
    await prisma.runtimeLease.deleteMany({ where: { key, token } });
  }
}

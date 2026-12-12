import { timingSafeEqual } from "node:crypto";
import { Prisma } from "@prisma/client";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { HttpError } from "../lib/http-error.js";
import { logger } from "../lib/logger.js";
import type { ExplanationJob } from "../ai/explanation.types.js";
import type { NotificationEmailJobData } from "../queues/notification.types.js";
import { JobLeaseLost, type JobGuard } from "./job-guard.js";
import { requestJobDispatch } from "./request-scope.js";

const key = (name: string) => `${env.REDIS_PREFIX}:${name}`;
const leaseMs = 120_000; // Longer than a bounded provider call; not held as a DB transaction.
const lock = (tx: Prisma.TransactionClient) =>
  tx.$executeRaw`SELECT pg_advisory_xact_lock(739184273)`;
const isAI = (kind: string) => kind === "EXPLANATION" || kind === "DRAFT";

async function reserve(
  tx: Prisma.TransactionClient,
  workspaceId: string,
  sessionId: string,
) {
  const now = new Date();
  for (const [name, limit, seconds] of [
    [`ai-session:${workspaceId}:${sessionId}`, env.AI_RATE_LIMIT_POINTS, 60],
    [`ai-workspace:${workspaceId}`, env.AI_RATE_LIMIT_POINTS, 60],
    [`ai-daily:${workspaceId}`, env.AI_DAILY_GENERATIONS, 86_400],
    ["ai-global-daily", env.AI_GLOBAL_DAILY_GENERATIONS, 86_400],
  ] as const) {
    const id = key(name),
      old = await tx.budgetWindow.findUnique({ where: { key: id } });
    if (old && old.expiresAt > now && old.count >= limit) {
      const code = seconds === 60 ? "AI_RATE_LIMITED" : "AI_DAILY_LIMIT";
      throw new HttpError(
        429,
        code,
        seconds === 60
          ? "AI generation rate limit reached."
          : "The daily AI allowance has been reached.",
      );
    }
    await tx.budgetWindow.upsert({
      where: { key: id },
      create: {
        key: id,
        count: 1,
        expiresAt: new Date(now.getTime() + seconds * 1000),
      },
      update:
        old && old.expiresAt > now
          ? { count: { increment: 1 } }
          : { count: 1, expiresAt: new Date(now.getTime() + seconds * 1000) },
    });
  }
}

async function parentStatus(
  tx: Prisma.TransactionClient,
  kind: string,
  id: string,
  status: "QUEUED" | "FAILED",
  errorCode: string | null = null,
) {
  const args = {
    where: { id, status: { not: "READY" as const } },
    data: { status, errorCode },
  };
  if (kind === "DRAFT") await tx.aIDraft.updateMany(args);
  else await tx.incidentExplanation.updateMany(args);
}

export async function enqueueDurableAI(
  kind: "EXPLANATION" | "DRAFT",
  recordId: string,
  actor: { workspaceId: string; sessionId: string },
  data: ExplanationJob,
) {
  const id = `ai-${recordId}`;
  try {
    const result = await prisma.$transaction(async (tx) => {
      await lock(tx);
      const parent =
        kind === "DRAFT"
          ? await tx.aIDraft.findUniqueOrThrow({ where: { id: recordId } })
          : await tx.incidentExplanation.findUniqueOrThrow({
              where: { id: recordId },
              include: { incident: { select: { workspaceId: true } } },
            });
      const workspaceId =
        "workspaceId" in parent
          ? parent.workspaceId
          : parent.incident.workspaceId;
      if (workspaceId !== actor.workspaceId || data.workspaceId !== workspaceId)
        throw new HttpError(403, "FORBIDDEN", "Workspace access denied.");
      if (parent.status === "READY") return { id: recordId, cached: true };
      const old = await tx.backgroundJob.findUnique({ where: { id } });
      if (old && ["PENDING", "RUNNING"].includes(old.status))
        return { id: recordId, cached: false };
      await reserve(tx, actor.workspaceId, actor.sessionId);
      await parentStatus(tx, kind, recordId, "QUEUED");
      const value = {
        workspaceId,
        kind,
        payload: data as unknown as Prisma.InputJsonValue,
        status: "PENDING",
        attempts: 0,
        maxAttempts: kind === "DRAFT" ? 1 : 2,
        availableAt: new Date(),
        leasedUntil: null,
        leaseToken: null,
        errorCode: null,
      };
      await tx.backgroundJob.upsert({
        where: { id },
        create: { id, ...value },
        update: value,
      });
      return { id: recordId, cached: false };
    });
    requestJobDispatch();
    return result;
  } catch (error) {
    // A rejected duplicate must never overwrite a job already owned by another caller.
    if (error instanceof HttpError && error.statusCode === 429) {
      const active = await prisma.backgroundJob.findUnique({ where: { id } });
      if (!active || !["PENDING", "RUNNING"].includes(active.status))
        await parentStatus(prisma, kind, recordId, "FAILED", error.code);
    }
    throw error;
  }
}

export async function enqueueDurableEmail(data: NotificationEmailJobData) {
  if (!env.NOTIFICATION_EMAIL_ENABLED) return;
  const notification = await prisma.notification.findUnique({
    where: { id: data.notificationId },
  });
  if (!notification) return;
  await prisma.backgroundJob.upsert({
    where: { id: `email-${data.notificationId}` },
    update: {},
    create: {
      id: `email-${data.notificationId}`,
      workspaceId: notification.workspaceId,
      kind: "EMAIL",
      maxAttempts: 3,
      payload: data as unknown as Prisma.InputJsonValue,
    },
  });
  requestJobDispatch();
}

export async function durableAIState(recordId: string) {
  const job = await prisma.backgroundJob.findUnique({
    where: { id: `ai-${recordId}` },
  });
  if (
    job?.status === "PENDING" ||
    (job?.status === "RUNNING" &&
      job.leasedUntil &&
      job.leasedUntil < new Date())
  )
    requestJobDispatch();
  return job;
}

export function validJobSecret(supplied: string | null) {
  const a = Buffer.from(supplied?.replace(/^Bearer /, "") ?? ""),
    b = Buffer.from(env.SERVERLESS_JOBS_SECRET ?? "");
  return b.length >= 32 && a.length === b.length && timingSafeEqual(a, b);
}

export async function dispatchPendingJobs(fetcher: typeof fetch = fetch) {
  if (env.HOSTING_MODE !== "serverless") return false;
  const now = new Date(),
    dispatchKey = key("job-dispatch");
  const dispatch = await prisma.$transaction(async (tx) => {
    await lock(tx);
    const worker = await tx.runtimeLease.findUnique({
      where: { key: key("job-worker") },
    });
    if (worker && worker.expiresAt > now) return false;
    const old = await tx.runtimeLease.findUnique({
      where: { key: dispatchKey },
    });
    if (old && old.expiresAt > now) return false;
    const job = await tx.backgroundJob.findFirst({
      where: {
        OR: [
          { status: "PENDING", availableAt: { lte: now } },
          { status: "RUNNING", leasedUntil: { lt: now } },
        ],
      },
      select: { id: true },
    });
    if (!job) return false;
    await tx.runtimeLease.upsert({
      where: { key: dispatchKey },
      create: {
        key: dispatchKey,
        token: "dispatch",
        expiresAt: new Date(now.getTime() + 15_000),
      },
      update: { expiresAt: new Date(now.getTime() + 15_000) },
    });
    return true;
  });
  if (!dispatch) return false;
  try {
    const response = await fetcher(
      new URL("/.netlify/functions/process-jobs", env.APP_ORIGIN).toString(),
      {
        method: "POST",
        redirect: "error",
        headers: { Authorization: `Bearer ${env.SERVERLESS_JOBS_SECRET}` },
        signal: AbortSignal.timeout(3000),
      },
    );
    if (!response.ok) throw new Error("Job dispatcher unavailable");
    await response.body?.cancel();
    return true;
  } catch {
    // The durable job remains pending. The next active poll or scheduled recovery retries it.
    logger.warn("Background dispatch delayed; durable jobs remain saved");
    return false;
  }
}

export function guardForJob(id: string, token: string): JobGuard {
  return (action) =>
    prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "BackgroundJob" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.backgroundJob.findUnique({ where: { id } });
      if (
        !current ||
        current.status !== "RUNNING" ||
        current.leaseToken !== token ||
        !current.leasedUntil ||
        current.leasedUntil <= new Date()
      )
        throw new JobLeaseLost();
      return action(tx);
    });
}

export async function drainJobs(
  options: {
    fetcher?: typeof fetch;
    sendMail?: (data: NotificationEmailJobData) => Promise<unknown>;
    maxJobs?: number;
    maxMs?: number;
  } = {},
) {
  const token = crypto.randomUUID(),
    workerKey = key("job-worker"),
    now = new Date();
  const acquired = await prisma.$transaction(async (tx) => {
    await lock(tx);
    const old = await tx.runtimeLease.findUnique({ where: { key: workerKey } });
    if (old && old.expiresAt > now) return false;
    await tx.runtimeLease.upsert({
      where: { key: workerKey },
      create: {
        key: workerKey,
        token,
        expiresAt: new Date(now.getTime() + leaseMs),
      },
      update: { token, expiresAt: new Date(now.getTime() + leaseMs) },
    });
    await tx.runtimeLease.deleteMany({ where: { key: key("job-dispatch") } });
    return true;
  });
  if (!acquired) return { processed: 0, busy: true };
  let processed = 0;
  const started = Date.now();
  try {
    while (
      processed < (options.maxJobs ?? 10) &&
      Date.now() - started < (options.maxMs ?? 90_000)
    ) {
      const job = await prisma.$transaction(async (tx) => {
        await lock(tx);
        const currentWorker = await tx.runtimeLease.findUnique({
          where: { key: workerKey },
        });
        if (
          currentWorker?.token !== token ||
          currentWorker.expiresAt <= new Date()
        )
          return null;
        const expired = await tx.backgroundJob.findMany({
          where: { status: "RUNNING", leasedUntil: { lt: new Date() } },
          take: 30,
        });
        for (const row of expired) {
          const failed = row.attempts >= row.maxAttempts;
          await tx.backgroundJob.update({
            where: { id: row.id },
            data: {
              status: failed ? "FAILED" : "PENDING",
              leaseToken: null,
              leasedUntil: null,
              availableAt: new Date(),
              errorCode: failed ? "AI_UNAVAILABLE" : null,
            },
          });
          if (failed && isAI(row.kind))
            await parentStatus(
              tx,
              row.kind,
              row.id.slice(3),
              "FAILED",
              "AI_UNAVAILABLE",
            );
        }
        const next = await tx.backgroundJob.findFirst({
          where: { status: "PENDING", availableAt: { lte: new Date() } },
          orderBy: [{ availableAt: "asc" }, { id: "asc" }],
        });
        if (!next) return null;
        const expiresAt = new Date(Date.now() + leaseMs);
        await tx.runtimeLease.update({
          where: { key: workerKey },
          data: { expiresAt },
        });
        return tx.backgroundJob.update({
          where: { id: next.id },
          data: {
            status: "RUNNING",
            attempts: { increment: 1 },
            leaseToken: token,
            leasedUntil: expiresAt,
          },
        });
      });
      if (!job) break;
      const guard = guardForJob(job.id, token);
      try {
        if (isAI(job.kind)) {
          const { createExplanationProcessor } =
            await import("../workers/explanation.processor.js");
          await createExplanationProcessor(
            options.fetcher ?? fetch,
            guard,
          )({
            data: job.payload as unknown as ExplanationJob,
            attemptsMade: job.attempts - 1,
            opts: { attempts: job.maxAttempts },
          } as never);
        } else {
          const data = job.payload as unknown as NotificationEmailJobData;
          const notification = await prisma.notification.findUnique({
            where: { id: data.notificationId },
            include: { user: { select: { email: true } } },
          });
          const member = notification
            ? await prisma.workspaceMember.findUnique({
                where: {
                  workspaceId_userId: {
                    workspaceId: job.workspaceId,
                    userId: notification.userId,
                  },
                },
              })
            : null;
          if (
            env.NOTIFICATION_EMAIL_ENABLED &&
            notification &&
            notification.workspaceId === job.workspaceId &&
            member?.notifyAssignments &&
            notification.user.email === data.recipientEmail
          ) {
            if (options.sendMail) await options.sendMail(data);
            else {
              const { sendEmail } =
                await import("../services/email.service.js");
              await sendEmail({
                to: data.recipientEmail,
                subject: data.subject,
                text: data.text,
                html: data.html,
              });
            }
          }
        }
        await guard((tx) =>
          tx.backgroundJob.update({
            where: { id: job.id },
            data: {
              status: "COMPLETED",
              payload: {},
              leaseToken: null,
              leasedUntil: null,
              errorCode: null,
            },
          }),
        );
      } catch (error) {
        if (error instanceof JobLeaseLost) {
          processed++;
          continue;
        }
        const retry =
          !(error instanceof JobLeaseLost) &&
          !(error instanceof Error && error.name === "UnrecoverableError") &&
          job.attempts < job.maxAttempts;
        await guard(async (tx) => {
          await tx.backgroundJob.update({
            where: { id: job.id },
            data: {
              status: retry ? "PENDING" : "FAILED",
              availableAt: new Date(Date.now() + 2000),
              leaseToken: null,
              leasedUntil: null,
              errorCode: "JOB_FAILED",
              ...(retry ? {} : { payload: {} }),
            },
          });
          if (isAI(job.kind)) {
            const args = {
              where: {
                id: job.id.slice(3),
                status: {
                  in: ["QUEUED", "PROCESSING"] as ("QUEUED" | "PROCESSING")[],
                },
              },
              data: {
                status: retry ? ("QUEUED" as const) : ("FAILED" as const),
                errorCode: retry ? null : "AI_UNAVAILABLE",
              },
            };
            if (job.kind === "DRAFT") await tx.aIDraft.updateMany(args);
            else await tx.incidentExplanation.updateMany(args);
          }
        }).catch((error) => {
          if (!(error instanceof JobLeaseLost)) throw error;
        });
      }
      processed++;
    }
  } finally {
    await prisma.runtimeLease.deleteMany({ where: { key: workerKey, token } });
    // Do not recurse in test runners; production handler dispatches the next batch.
  }
  return { processed, busy: false };
}

export const requestPendingDispatch = requestJobDispatch;

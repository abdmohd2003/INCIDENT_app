import { enqueueDurableAI, durableAIState } from "../serverless/jobs.js";
import { RateLimiterRedis, RateLimiterRes } from "rate-limiter-flexible";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { rateLimitRedis, redisPrefix } from "../lib/redis.js";
import { HttpError } from "../lib/http-error.js";
import {
  AI_ERROR_MESSAGES,
  AI_WORKER_HEALTH_KEY,
  PROMPT_VERSION,
} from "../ai/explanation.types.js";
import { buildExplanationSource } from "../ai/explanation.source.js";
import {
  configuredAIModel,
  getExplanationQueue,
} from "../queues/explanation.queue.js";

const limiter =
  env.HOSTING_MODE === "serverless"
    ? null
    : new RateLimiterRedis({
        storeClient: rateLimitRedis,
        keyPrefix: `${redisPrefix}:ai-generations`,
        points: env.AI_RATE_LIMIT_POINTS,
        duration: 60,
      });
const dailyLimiter =
  env.HOSTING_MODE === "serverless"
    ? null
    : new RateLimiterRedis({
        storeClient: rateLimitRedis,
        keyPrefix: `${redisPrefix}:ai-daily`,
        points: env.AI_DAILY_GENERATIONS,
        duration: 86_400,
      });
const globalDailyLimiter =
  env.HOSTING_MODE === "serverless"
    ? null
    : new RateLimiterRedis({
        storeClient: rateLimitRedis,
        keyPrefix: `${redisPrefix}:ai-global-daily`,
        points: env.AI_GLOBAL_DAILY_GENERATIONS,
        duration: 86_400,
      });

export async function reserveBudget(sessionKey: string, workspaceId: string) {
  try {
    await limiter!.consume(`${workspaceId}:session-${sessionKey}`);
    await limiter!.consume(`workspace-${workspaceId}`);
  } catch (error) {
    if (error instanceof RateLimiterRes)
      throw new HttpError(
        429,
        "AI_RATE_LIMITED",
        AI_ERROR_MESSAGES.AI_RATE_LIMITED,
      );
    throw new HttpError(
      503,
      "AI_UNAVAILABLE",
      AI_ERROR_MESSAGES.AI_UNAVAILABLE,
    );
  }
  try {
    await dailyLimiter!.consume(`workspace-${workspaceId}`);
    await globalDailyLimiter!.consume("all-workspaces");
  } catch (error) {
    if (error instanceof RateLimiterRes)
      throw new HttpError(
        429,
        "AI_DAILY_LIMIT",
        AI_ERROR_MESSAGES.AI_DAILY_LIMIT,
      );
    throw new HttpError(
      503,
      "AI_UNAVAILABLE",
      AI_ERROR_MESSAGES.AI_UNAVAILABLE,
    );
  }
}

async function loadSource(incidentId: string, workspaceId: string) {
  const incident = await prisma.incident.findUnique({
    where: { id: incidentId, workspaceId },
    select: {
      id: true,
      title: true,
      description: true,
      status: true,
      severity: true,
      createdAt: true,
      updatedAt: true,
      resolvedAt: true,
      assignedToId: true,
      dueAt: true,
      blockedReason: true,
      service: true,
      labels: true,
      resolution: true,
      tasks: {
        select: { title: true, done: true, dueAt: true },
        take: 30,
        orderBy: { createdAt: "asc" },
      },
      comments: {
        select: { id: true, content: true, createdAt: true, updatedAt: true },
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        take: 10,
      },
      events: {
        select: { id: true, message: true, type: true, createdAt: true },
        orderBy: [{ createdAt: "desc" }, { id: "asc" }],
        take: 15,
      },
      _count: { select: { comments: true, events: true } },
    },
  });
  if (!incident)
    throw new HttpError(404, "INCIDENT_NOT_FOUND", "Issue not found");
  return buildExplanationSource({
    ...incident,
    planning: JSON.stringify({
      dueAt: incident.dueAt,
      blockedReason: incident.blockedReason,
      service: incident.service,
      labels: incident.labels,
      resolution: incident.resolution,
      tasks: incident.tasks,
    }),
  });
}

export async function getIncidentExplanation(
  incidentId: string,
  workspaceId: string,
) {
  const { sourceHash } = await loadSource(incidentId, workspaceId);
  if (!env.AI_ENABLED)
    return {
      enabled: false,
      status: "disabled",
      workerAvailable: false,
      stale: false,
      record: null,
    };
  const identity = {
    incidentId,
    sourceHash,
    provider: env.AI_PROVIDER,
    model: configuredAIModel(),
    promptVersion: PROMPT_VERSION,
  };
  const current = await prisma.incidentExplanation.findUnique({
    where: { incidentId_sourceHash_provider_model_promptVersion: identity },
  });
  let record =
    current ??
    (await prisma.incidentExplanation.findFirst({
      where: {
        incidentId,
        provider: env.AI_PROVIDER,
        model: configuredAIModel(),
        promptVersion: PROMPT_VERSION,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    }));
  if (record && ["QUEUED", "PROCESSING"].includes(record.status)) {
    const job =
      env.HOSTING_MODE === "serverless"
        ? await durableAIState(record.id)
        : await getExplanationQueue().getJob(record.id);
    const state =
      job && "getState" in job
        ? await job.getState()
        : job?.status.toLowerCase();
    const missing = !job && Date.now() - record.updatedAt.getTime() > 30_000;
    if (state === "failed" || state === "completed" || missing) {
      // Queue-level failures (for example, exhausted stalled-job recovery) do not run
      // the processor's catch block. Surface them instead of polling indefinitely.
      await prisma.incidentExplanation.updateMany({
        where: { id: record.id, status: { in: ["QUEUED", "PROCESSING"] } },
        data: { status: "FAILED", errorCode: "AI_UNAVAILABLE" },
      });
      record = await prisma.incidentExplanation.findUnique({
        where: { id: record.id },
      });
    }
  }
  const workerAvailable =
    env.HOSTING_MODE === "serverless" ||
    (await rateLimitRedis.get(`${redisPrefix}:${AI_WORKER_HEALTH_KEY}`)) ===
      "1";
  return {
    enabled: true,
    provider: env.AI_PROVIDER,
    model: configuredAIModel(),
    workerAvailable,
    status: record?.status.toLowerCase() ?? "idle",
    stale: Boolean(record && record.sourceHash !== sourceHash),
    record: record
      ? {
          id: record.id,
          generatedAt: record.generatedAt,
          createdAt: record.createdAt,
          result: record.result,
          errorCode: record.errorCode,
          errorMessage: record.errorCode
            ? (AI_ERROR_MESSAGES[record.errorCode] ??
              AI_ERROR_MESSAGES.AI_UNAVAILABLE)
            : null,
        }
      : null,
  };
}

export async function requestIncidentExplanation(
  incidentId: string,
  sessionKey: string,
  workspaceId: string,
) {
  if (!env.AI_ENABLED)
    throw new HttpError(
      409,
      "AI_DISABLED",
      "Issue explanations are disabled for this workspace.",
    );
  const { source, sourceHash } = await loadSource(incidentId, workspaceId);
  const identity = {
    incidentId,
    sourceHash,
    provider: env.AI_PROVIDER,
    model: configuredAIModel(),
    promptVersion: PROMPT_VERSION,
  };
  const where = {
    incidentId_sourceHash_provider_model_promptVersion: identity,
  };
  const existing = await prisma.incidentExplanation.findUnique({ where });
  if (existing?.status === "READY") return { id: existing.id, cached: true };
  if (env.HOSTING_MODE === "serverless") {
    await prisma.incidentExplanation.createMany({
      data: [identity],
      skipDuplicates: true,
    });
    const record = await prisma.incidentExplanation.findUniqueOrThrow({
      where,
    });
    return enqueueDurableAI(
      "EXPLANATION",
      record.id,
      { workspaceId, sessionId: sessionKey },
      { explanationId: record.id, workspaceId, source },
    );
  }
  if (
    (await rateLimitRedis.get(`${redisPrefix}:${AI_WORKER_HEALTH_KEY}`)) !== "1"
  ) {
    throw new HttpError(
      503,
      "AI_WORKER_UNAVAILABLE",
      "The explanation worker is unavailable. Start the AI worker and try again.",
    );
  }
  const queue = getExplanationQueue();
  const existingJob = existing ? await queue.getJob(existing.id) : undefined;
  if (
    existingJob &&
    ["active", "waiting", "delayed", "prioritized"].includes(
      await existingJob.getState(),
    )
  ) {
    return { id: existing!.id, cached: false };
  }
  // Prisma can emulate compound-key upserts with a read then insert. ON CONFLICT
  // avoids a unique-constraint error when two visitors submit the same source.
  await prisma.incidentExplanation.createMany({
    data: [identity],
    skipDuplicates: true,
  });
  const record = await prisma.incidentExplanation.findUniqueOrThrow({ where });
  if (record.status === "READY") return { id: record.id, cached: true };
  // This advisory lock covers explicit retries across concurrent API requests. The job ID also
  // deduplicates first submissions. A short lease bounds recovery if enqueueing is interrupted.
  const lockKey = `${redisPrefix}:ai-enqueue:${record.id}`;
  const lockToken = crypto.randomUUID();
  if ((await rateLimitRedis.set(lockKey, lockToken, "EX", 15, "NX")) !== "OK")
    return { id: record.id, cached: false };
  try {
    const job = await queue.getJob(record.id);
    const state = await job?.getState();
    if (
      state &&
      ["active", "waiting", "delayed", "prioritized"].includes(state)
    )
      return { id: record.id, cached: false };
    try {
      await reserveBudget(sessionKey, workspaceId);
    } catch (error) {
      await prisma.incidentExplanation.updateMany({
        where: { id: record.id, status: { not: "READY" } },
        data: {
          status: "FAILED",
          errorCode: error instanceof HttpError ? error.code : "AI_UNAVAILABLE",
        },
      });
      throw error;
    }
    if (state === "failed") {
      await prisma.incidentExplanation.update({
        where: { id: record.id },
        data: { status: "QUEUED", errorCode: null },
      });
      await job!.retry("failed", { resetAttemptsMade: true });
    } else if (!job || state === "completed") {
      if (job) await job.remove();
      await prisma.incidentExplanation.update({
        where: { id: record.id },
        data: { status: "QUEUED", errorCode: null },
      });
      await queue.add(
        "explain-incident",
        { explanationId: record.id, workspaceId, source },
        { jobId: record.id },
      );
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(
      503,
      "AI_UNAVAILABLE",
      "The explanation could not be queued. Please try again.",
    );
  } finally {
    await rateLimitRedis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      1,
      lockKey,
      lockToken,
    );
  }
  return { id: record.id, cached: false };
}

import { Worker } from "bullmq";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { getRedisUrl, rateLimitRedis, redisPrefix, closeRateLimitRedis } from "../lib/redis.js";
import { logger } from "../lib/logger.js";
import { AI_WORKER_HEALTH_KEY, EXPLANATION_QUEUE, type ExplanationJob } from "../ai/explanation.types.js";
import { processExplanation } from "./explanation.processor.js";

if (!env.AI_ENABLED) {
  logger.info("AI is disabled; explanation worker not started");
  await closeRateLimitRedis();
  process.exit(0);
}

const healthKey = `${redisPrefix}:${AI_WORKER_HEALTH_KEY}`;
const worker = new Worker<ExplanationJob>(EXPLANATION_QUEUE, processExplanation, {
  connection: { url: getRedisUrl(), maxRetriesPerRequest: null },
  prefix: redisPrefix, concurrency: env.AI_WORKER_CONCURRENCY,
});
const refresh = () => void rateLimitRedis.set(healthKey, "1", "EX", 30).catch(() => logger.warn("Could not refresh AI worker heartbeat"));
const heartbeat = setInterval(refresh, 10_000);
heartbeat.unref();
worker.on("ready", () => {
  refresh();
  logger.info({ provider: env.AI_PROVIDER, concurrency: env.AI_WORKER_CONCURRENCY }, "AI explanation worker ready");
});
rateLimitRedis.on("ready", refresh);
worker.on("error", () => logger.error("AI worker connection error"));
worker.on("failed", (job) => logger.warn({ jobId: job?.id, attempt: job?.attemptsMade }, "AI explanation attempt failed"));
worker.on("stalled", (jobId) => logger.warn({ jobId }, "AI explanation job stalled; queue will recover it"));

let stopping = false;
async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearInterval(heartbeat);
  const deadline = setTimeout(() => process.exit(1), 70_000);
  deadline.unref();
  await worker.close();
  await rateLimitRedis.del(healthKey).catch(() => undefined);
  await closeRateLimitRedis();
  await prisma.$disconnect();
  clearTimeout(deadline);
  process.exit(0);
}
process.on("SIGINT", () => void shutdown());
process.on("SIGTERM", () => void shutdown());

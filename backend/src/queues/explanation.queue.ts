import { Queue } from "bullmq";
import { env } from "../config/env.js";
import { getRedisUrl, redisPrefix } from "../lib/redis.js";
import { logger } from "../lib/logger.js";
import { EXPLANATION_QUEUE, type ExplanationJob } from "../ai/explanation.types.js";

let queue: Queue<ExplanationJob> | undefined;
export function getExplanationQueue() {
  if (!queue) {
    queue = new Queue<ExplanationJob>(EXPLANATION_QUEUE, {
      connection: { url: getRedisUrl(), maxRetriesPerRequest: 1, enableOfflineQueue: false },
      prefix: redisPrefix,
      defaultJobOptions: {
        attempts: 2, backoff: { type: "exponential", delay: 2000 },
        removeOnComplete: { age: 3600, count: env.QUEUE_HISTORY_COUNT },
        removeOnFail: { age: 86_400, count: env.QUEUE_HISTORY_COUNT },
      },
    });
    queue.on("error", () => logger.error("AI queue connection error"));
  }
  return queue;
}

export async function closeExplanationQueue() {
  await queue?.close();
  queue = undefined;
}

export const configuredAIModel = () => env.AI_PROVIDER === "mock" ? `mock-explainer-v1-${env.AI_MOCK_SCENARIO}` : env.AI_MODEL;

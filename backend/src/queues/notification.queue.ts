import { enqueueDurableEmail } from "../serverless/jobs.js";
import { Queue } from "bullmq";

import { env } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { getRedisUrl, redisPrefix } from "../lib/redis.js";
import {
  NOTIFICATION_QUEUE_NAME,
  type NotificationEmailJobData,
} from "./notification.types.js";

export { NOTIFICATION_QUEUE_NAME } from "./notification.types.js";
export type { NotificationEmailJobData } from "./notification.types.js";

let queue: Queue<NotificationEmailJobData> | undefined;

export function getNotificationQueue() {
  if (queue) return queue;
  queue = new Queue<NotificationEmailJobData>(NOTIFICATION_QUEUE_NAME, {
    connection: {
      url: getRedisUrl(),
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
    },
    prefix: redisPrefix,
    defaultJobOptions: {
      attempts: env.QUEUE_JOB_ATTEMPTS,
      backoff: {
        type: "exponential",
        delay: env.QUEUE_BACKOFF_MS,
      },
      removeOnComplete: {
        age: 60 * 60,
        count: env.QUEUE_HISTORY_COUNT,
      },
      removeOnFail: {
        age: 24 * 60 * 60,
        count: env.QUEUE_HISTORY_COUNT,
      },
    },
  });
  queue.on("error", (error) => {
    logger.error({ err: error }, "Notification queue error");
  });
  return queue;
}

export async function closeNotificationQueue() {
  await queue?.close();
  queue = undefined;
}

export const enqueueNotificationEmail = async (
  data: NotificationEmailJobData,
) => {
  if (env.HOSTING_MODE === "serverless") return enqueueDurableEmail(data);
  return getNotificationQueue().add("send-notification-email", data, {
    jobId: `notification-${data.notificationId}`,
  });
};

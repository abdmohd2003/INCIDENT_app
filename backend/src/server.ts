import "dotenv/config";

import { createServer, type ServerResponse } from "node:http";

import { env } from "./config/env.js";
import app from "./app.js";
import { closeSocket, initializeSocket } from "./realtime/socket.js";
import { logger } from "./lib/logger.js";
import { prisma } from "./lib/prisma.js";
import { closeRateLimitRedis } from "./lib/redis.js";
import { closeNotificationQueue } from "./queues/notification.queue.js";
import { closeExplanationQueue } from "./queues/explanation.queue.js";
import { startMaintenance } from "./services/maintenance.service.js";

const server = createServer(app);
const activeResponses = new Set<ServerResponse>();
server.on("request", (_request, response) => {
  if (response.writableFinished) return;
  activeResponses.add(response);
  const completed = () => activeResponses.delete(response);
  response.once("finish", completed);
  response.once("close", completed);
});
initializeSocket(server);
const stopMaintenance = startMaintenance();

server.listen(env.PORT, () => {
  logger.info({ port: env.PORT }, "Issue API listening");
});

let shuttingDown = false;

const shutdown = async (signal: string) => {
  if (shuttingDown) return;
  shuttingDown = true;
  stopMaintenance();
  logger.info({ signal }, "API shutdown started");
  const deadline = setTimeout(() => {
    logger.error("API shutdown exceeded its deadline");
    server.closeAllConnections();
    process.exit(1);
  }, 10_000);
  deadline.unref();
  server.closeIdleConnections();

  try {
    const closingSockets = closeSocket();
    // Socket.IO initiates HTTP close asynchronously. Drain in-flight responses,
    // then explicitly release idle keepalive connections on Bun as well as Node.
    await new Promise<void>((resolve) => setImmediate(resolve));
    const drainStarted = Date.now();
    while (activeResponses.size && Date.now() - drainStarted < 5000) {
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    server.closeAllConnections();
    await closingSockets;
    if (server.listening) {
      await new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
      });
    }
    await closeNotificationQueue();
    await closeExplanationQueue();
    await closeRateLimitRedis();
    await prisma.$disconnect();
    logger.info("API shutdown complete");
    clearTimeout(deadline);
    process.exit(0);
  } catch (error) {
    logger.fatal({ err: error }, "API shutdown failed");
    process.exit(1);
  }
};

process.on("SIGINT", () => void shutdown("SIGINT"));
process.on("SIGTERM", () => void shutdown("SIGTERM"));

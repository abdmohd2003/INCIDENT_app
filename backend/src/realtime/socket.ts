import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer } from "socket.io";
import { env, isAllowedOrigin } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { consumeRealtimeTicket } from "../services/session.service.js";
import { prisma } from "../lib/prisma.js";
import type { IncidentServerEvents } from "./events.js";

interface SocketData {
  user: { id: string; role: string; sessionId: string; expiresAt: number };
}
let io: SocketIOServer<Record<string, never>, IncidentServerEvents, Record<string, never>, SocketData> | null = null;

export function initializeSocket(httpServer: HttpServer) {
  io = new SocketIOServer(httpServer, {
    transports: ["websocket"],
    cors: { origin: env.corsOrigins, credentials: true },
    allowRequest: (request, callback) => {
      const allowed = isAllowedOrigin(request.headers.origin);
      callback(allowed ? null : "Origin is not allowed", allowed);
    },
  });
  io.use(async (socket, next) => {
    try {
      const session = await consumeRealtimeTicket(socket.handshake.auth?.ticket);
      socket.data.user = { id: session.userId, role: session.user.role, sessionId: session.id, expiresAt: session.expiresAt.getTime() };
      next();
    } catch { next(new Error("Authentication failed")); }
  });
  io.on("connection", (socket) => {
    const { id, sessionId, expiresAt } = socket.data.user;
    socket.join(`user:${id}`);
    socket.join(`session:${sessionId}`);
    const expire = setTimeout(() => socket.disconnect(true), Math.max(0, expiresAt - Date.now()));
    expire.unref();
    // Also catch operator revocation and account deletion, including across API instances.
    const recheck = setInterval(() => {
      void prisma.authSession.findUnique({ where: { id: sessionId }, include: { user: { select: { role: true } } } })
        .then((session) => {
          if (!session || session.expiresAt.getTime() <= Date.now() || session.user.role !== socket.data.user.role) socket.disconnect(true);
        }).catch(() => socket.disconnect(true));
    }, 15_000);
    recheck.unref();
    logger.info({ socketId: socket.id, userId: id }, "WebSocket client connected");
    socket.on("disconnect", () => { clearTimeout(expire); clearInterval(recheck); });
  });
  io.engine.on("connection_error", (error) => logger.warn({ code: error.code }, "WebSocket handshake failed"));
  return io;
}
export const getIO = () => {
  if (!io) throw new Error("Socket.IO server has not been initialized");
  return io;
};
export const disconnectSession = (sessionId: string) => { io?.in(`session:${sessionId}`).disconnectSockets(true); };
export const getSocketHealth = () => ({ initialized: io !== null, connectedClients: io?.engine.clientsCount ?? 0 });
export async function closeSocket() {
  if (!io) return;
  const current = io;
  io = null;
  await new Promise<void>((resolve) => current.close(() => resolve()));
}

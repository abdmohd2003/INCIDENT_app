import type { Server as HttpServer } from "node:http";
import { Server as SocketIOServer } from "socket.io";
import { env, isAllowedOrigin } from "../config/env.js";
import { logger } from "../lib/logger.js";
import { consumeRealtimeTicket } from "../services/session.service.js";
import { prisma } from "../lib/prisma.js";
import type { IncidentServerEvents } from "./events.js";

interface SocketData {
  user: { id: string; role: string; workspaceId: string; sessionId: string; expiresAt: number };
}
let io: SocketIOServer<Record<string, never>, IncidentServerEvents, Record<string, never>, SocketData> | null = null;
let recheckTimer: ReturnType<typeof setInterval> | undefined;
let checkingSessions = false;

async function recheckSessions() {
  const current = io;
  if (!current || checkingSessions || !current.engine.clientsCount) return;
  checkingSessions = true;
  try {
    const sessionIds = [...new Set([...current.sockets.sockets.values()].map((socket) => socket.data.user.sessionId))];
    for (let offset = 0; offset < sessionIds.length; offset += 200) {
      const ids = sessionIds.slice(offset, offset + 200);
      const sessions = await prisma.authSession.findMany({
        where: { id: { in: ids } }, select: { id: true, workspaceId: true, expiresAt: true, membership: { select: { role: true } } },
      });
      const byId = new Map(sessions.map((session) => [session.id, session]));
      const batch = new Set(ids);
      for (const socket of current.sockets.sockets.values()) {
        if (!batch.has(socket.data.user.sessionId)) continue;
        const session = byId.get(socket.data.user.sessionId);
        if (!session || session.expiresAt.getTime() <= Date.now() || session.workspaceId !== socket.data.user.workspaceId || session.membership.role !== socket.data.user.role) socket.disconnect(true);
      }
    }
  } catch {
    for (const socket of current.sockets.sockets.values()) socket.disconnect(true);
  } finally { checkingSessions = false; }
}

export function initializeSocket(httpServer: HttpServer) {
  io = new SocketIOServer(httpServer, {
    transports: ["websocket"],
    maxHttpBufferSize: 16 * 1024,
    cors: { origin: env.corsOrigins, credentials: true },
    allowRequest: (request, callback) => {
      const allowed = isAllowedOrigin(request.headers.origin) && (io?.engine.clientsCount ?? 0) < env.SOCKET_MAX_CONNECTIONS;
      callback(allowed ? null : "Origin is not allowed", allowed);
    },
  });
  io.use(async (socket, next) => {
    try {
      const session = await consumeRealtimeTicket(socket.handshake.auth?.ticket);
      socket.data.user = { id: session.userId, role: session.user.role, workspaceId: session.workspaceId, sessionId: session.id, expiresAt: session.expiresAt.getTime() };
      next();
    } catch { next(new Error("Authentication failed")); }
  });
  io.on("connection", (socket) => {
    if (io!.engine.clientsCount > env.SOCKET_MAX_CONNECTIONS) { socket.disconnect(true); return; }
    const { id, sessionId, expiresAt } = socket.data.user;
    socket.join(`user:${id}`);
    socket.join(`session:${sessionId}`);
    socket.join(`workspace:${socket.data.user.workspaceId}`);
    const expire = setTimeout(() => socket.disconnect(true), Math.max(0, expiresAt - Date.now()));
    expire.unref();
    logger.info({ socketId: socket.id, userId: id }, "WebSocket client connected");
    socket.on("disconnect", () => { clearTimeout(expire); });
  });
  // One bounded batch check for sessions, rather than one database timer per browser tab.
  recheckTimer = setInterval(() => void recheckSessions(), env.SOCKET_SESSION_RECHECK_MS);
  recheckTimer.unref();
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
  clearInterval(recheckTimer);
  recheckTimer = undefined;
  await new Promise<void>((resolve) => current.close(() => resolve()));
}

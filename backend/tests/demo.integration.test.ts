import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { io, type Socket } from "socket.io-client";

const enabled = process.env.RUN_INTEGRATION_TESTS === "true";
const suite = enabled ? describe : describe.skip;

suite("public demo integration", () => {
  let server: Server;
  let base: string;
  let modules: {
    prisma: typeof import("../src/lib/prisma.js").prisma;
    redis: typeof import("../src/lib/redis.js").rateLimitRedis;
    closeQueue: typeof import("../src/queues/notification.queue.js").closeNotificationQueue;
    sessions: typeof import("../src/services/session.service.js");
    seed: typeof import("../src/demo/seed.js").seedDemo;
    socket: typeof import("../src/realtime/socket.js");
    env: typeof import("../src/config/env.js").env;
  };
  let first: { token: string; user: { id: string; role: string } };
  let second: typeof first;
  const sockets: Socket[] = [];
  const request = (path: string, token?: string, init: RequestInit = {}) => fetch(`${base}/api/v1${path}`, {
    ...init, headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(process.env.API_PROXY_SECRET ? { "X-Proxy-Secret": process.env.API_PROXY_SECRET } : {}), ...init.headers },
  });

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (!url.pathname.endsWith("_test") || !["localhost", "127.0.0.1"].includes(url.hostname) || !process.env.REDIS_PREFIX?.startsWith("incident_test")) {
      throw new Error("Integration tests require a local *_test database and incident_test Redis prefix.");
    }
    if (process.env.NODE_ENV !== "test" || process.env.DEMO_MODE !== "true") throw new Error("Set NODE_ENV=test and DEMO_MODE=true explicitly.");
    process.env.REDIS_PREFIX += `_${crypto.randomUUID()}`;
    process.env.API_PROXY_SECRET = "integration-only-proxy-secret-32-characters";
    process.env.SENTRY_DSN = "";
    process.env.SOCKET_SESSION_RECHECK_MS = "250";
    const [{ prisma }, { rateLimitRedis }, { closeNotificationQueue }, sessions, { seedDemo }, socket, { env }, { default: app }] = await Promise.all([
      import("../src/lib/prisma.js"), import("../src/lib/redis.js"), import("../src/queues/notification.queue.js"),
      import("../src/services/session.service.js"), import("../src/demo/seed.js"), import("../src/realtime/socket.js"),
      import("../src/config/env.js"), import("../src/app.js"),
    ]);
    modules = { prisma, redis: rateLimitRedis, closeQueue: closeNotificationQueue, sessions, seed: seedDemo, socket, env };
    if (rateLimitRedis.status !== "ready") await new Promise<void>((resolve) => rateLimitRedis.once("ready", () => resolve()));
    await seedDemo(prisma);
    first = await sessions.createSession("c000000000000000000000001", true);
    second = await sessions.createSession(first.user.id, true);
    server = createServer(app);
    socket.initializeSocket(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Test server did not start");
    base = `http://127.0.0.1:${address.port}`;
  }, 30_000);

  afterAll(async () => {
    for (const client of sockets) client.disconnect();
    if (!modules) return;
    server?.closeAllConnections();
    await modules.socket.closeSocket();
    if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    await modules.closeQueue();
    await modules.redis.quit();
    await modules.prisma.$disconnect();
  }, 15_000);

  test("unauthenticated visitors cannot read incident data", async () => {
    expect((await request("/incidents")).status).toBe(401);
    expect((await request("/users")).status).toBe(401);
    expect((await request("/notifications")).status).toBe(401);
  });

  test("shared demo accounts expose only the current visitor session", async () => {
    const a = await (await request("/auth/sessions", first.token)).json();
    const b = await (await request("/auth/sessions", second.token)).json();
    expect(a.sessions).toHaveLength(1);
    expect(b.sessions).toHaveLength(1);
    expect(a.sessions[0].id).not.toBe(b.sessions[0].id);
    expect(a.sessions[0].id).toBe(a.currentSessionId);
  });

  test("direct API access cannot bypass the authenticated frontend proxy", async () => {
    const response = await fetch(`${base}/api/v1/auth/demo`, { method: "POST" });
    expect(response.status).toBe(403);
  });

  test("one-click entry issues a bounded VIEWER session with only a hashed token persisted", async () => {
    const response = await request("/auth/demo", undefined, { method: "POST" });
    expect(response.status).toBe(201);
    const session = await response.json();
    expect(session.user.role).toBe("VIEWER");
    expect(session.isDemo).toBe(true);
    expect(Date.parse(session.expiresAt)).toBeGreaterThan(Date.now());
    const stored = await modules.prisma.authSession.findFirstOrThrow({ where: { userId: session.user.id }, orderBy: { createdAt: "desc" } });
    expect(stored.tokenHash).not.toBe(session.token);
    expect(stored.tokenHash).toHaveLength(64);
  });

  test("all incident writes, registration and credential login are denied in demo mode", async () => {
    const incident = "/incidents/c000000000000000000000101";
    for (const [path, method] of [["/incidents", "POST"], [incident, "PUT"], [`${incident}/status`, "PATCH"],
      [`${incident}/assign`, "PATCH"], [`${incident}/comments`, "POST"], [`${incident}/reopen`, "POST"],
      ["/auth/register", "POST"], ["/auth/login", "POST"]]) {
      expect((await request(path, first.token, { method, body: "{}" })).status).toBe(403);
    }
  });

  test("fixtures are repeatable, chronological and produce useful dashboard data", async () => {
    const before = await modules.prisma.incident.count();
    await modules.seed(modules.prisma);
    expect(await modules.prisma.incident.count()).toBe(before);
    const incidents = await modules.prisma.incident.findMany({ where: { resolvedAt: { not: null } } });
    for (const incident of incidents) expect(incident.resolvedAt!.getTime()).toBeGreaterThan(incident.createdAt.getTime());
    const stats = await (await request("/incidents/stats", first.token)).json();
    expect(stats.mttrMinutes).toBeGreaterThan(0);
    expect(stats.sev1Open).toBe(1);
    expect(stats.active).toBe(4);
    expect(stats.mttrMinutes).toBeCloseTo(45.625, 3);
    expect(stats.daily).toHaveLength(14);
    expect(stats.daily.reduce((sum: number, day: { count: number }) => sum + day.count, 0)).toBe(12);
    const details = await (await request("/incidents/c000000000000000000000101", first.token)).json();
    expect(details.createdBy.name).toBe("Alex Morgan");
    expect(details.assignedTo.name).toBe("Sam Chen");
  });

  test("notification read receipts are private to each visitor session", async () => {
    const list = await (await request("/notifications", first.token)).json();
    const notification = list.data.find((item: { isRead: boolean }) => !item.isRead);
    expect(notification).toBeDefined();
    expect((await request(`/notifications/${notification.id}/read`, first.token, { method: "PATCH" })).status).toBe(200);
    const left = await (await request("/notifications", first.token)).json();
    const right = await (await request("/notifications", second.token)).json();
    expect(left.data.find((item: { id: string }) => item.id === notification.id).isRead).toBe(true);
    expect(right.data.find((item: { id: string }) => item.id === notification.id).isRead).toBe(false);
    expect((await request("/notifications/c000000000000000000009999/read", first.token, { method: "PATCH" })).status).toBe(404);
    expect((await request("/notifications?page=0", first.token)).status).toBe(400);
  });

  test("expired and revoked sessions cannot use HTTP or mint realtime tickets", async () => {
    const expired = await modules.sessions.createSession(first.user.id, true);
    const record = await modules.sessions.findSession(expired.token);
    await modules.prisma.authSession.update({ where: { id: record.id }, data: { expiresAt: new Date(Date.now() - 1) } });
    expect((await request("/incidents", expired.token)).status).toBe(401);
    expect((await request("/auth/realtime-ticket", expired.token, { method: "POST" })).status).toBe(401);
    expect((await request("/auth/logout", second.token, { method: "POST" })).status).toBe(200);
    expect((await request("/incidents", second.token)).status).toBe(401);
  });

  test("realtime tickets are single-use and logout disconnects an established socket", async () => {
    const auth = await modules.sessions.createSession(first.user.id, true);
    const { ticket } = await (await request("/auth/realtime-ticket", auth.token, { method: "POST" })).json();
    const client = io(base, { transports: ["websocket"], auth: { ticket }, reconnection: false, autoConnect: false });
    sockets.push(client);
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Socket connection timed out")), 3000);
      client.once("connect", () => { clearTimeout(timeout); resolve(); });
      client.once("connect_error", (error) => { clearTimeout(timeout); reject(error); });
      client.connect();
    });
    await expect(modules.sessions.consumeRealtimeTicket(ticket)).rejects.toThrow("already used");
    const disconnected = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Socket was not revoked")), 3000);
      client.once("disconnect", () => { clearTimeout(timeout); resolve(); });
    });
    expect((await request("/auth/logout", auth.token, { method: "POST" })).status).toBe(200);
    await disconnected;
    expect(client.connected).toBe(false);
  }, 10_000);

  test("established sockets are disconnected at session expiry", async () => {
    const auth = await modules.sessions.createSession(first.user.id, true);
    const session = await modules.sessions.findSession(auth.token);
    await modules.prisma.authSession.update({ where: { id: session.id }, data: { expiresAt: new Date(Date.now() + 800) } });
    const { ticket } = await (await request("/auth/realtime-ticket", auth.token, { method: "POST" })).json();
    const client = io(base, { transports: ["websocket"], auth: { ticket }, reconnection: false, autoConnect: false });
    sockets.push(client);
    await new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Expiry did not disconnect the socket")), 3000);
      client.once("connect_error", reject);
      client.once("disconnect", () => { clearTimeout(timeout); resolve(); });
      client.connect();
    });
    expect(client.connected).toBe(false);
    expect((await request("/incidents", auth.token)).status).toBe(401);
  });

  test("batch revocation disconnects multiple tabs belonging to a deleted session", async () => {
    const auth = await modules.sessions.createSession(first.user.id, true);
    const session = await modules.sessions.findSession(auth.token);
    const clients: Socket[] = [];
    for (let index = 0; index < 2; index++) {
      const { ticket } = await (await request("/auth/realtime-ticket", auth.token, { method: "POST" })).json();
      const client = io(base, { transports: ["websocket"], auth: { ticket }, reconnection: false, autoConnect: false });
      clients.push(client);
      sockets.push(client);
      await new Promise<void>((resolve, reject) => {
        const timeout = setTimeout(() => reject(new Error("Socket did not connect")), 3000);
        client.once("connect", () => { clearTimeout(timeout); resolve(); });
        client.once("connect_error", (error) => { clearTimeout(timeout); reject(error); });
        client.connect();
      });
    }
    const disconnected = clients.map((client) => new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("Batch revocation did not disconnect the tab")), 2000);
      client.once("disconnect", () => { clearTimeout(timeout); resolve(); });
    }));
    await modules.prisma.authSession.delete({ where: { id: session.id } });
    await Promise.all(disconnected);
    expect(clients.every((client) => !client.connected)).toBe(true);
  });

  test("VIEWER writes are also denied by role checks outside demo mode", async () => {
    modules.env.DEMO_MODE = false;
    try {
      const viewer = await modules.sessions.createSession(first.user.id);
      expect((await request("/incidents", viewer.token, { method: "POST", body: JSON.stringify({ title: "Denied" }) })).status).toBe(403);
    } finally { modules.env.DEMO_MODE = true; }
  });

  test("demo seeding and access refuse databases containing unrelated records", async () => {
    const other = await modules.prisma.user.create({ data: {
      name: "Isolated test record", email: `isolation-${crypto.randomUUID()}@example.invalid`, passwordHash: "not-a-login-credential", role: "VIEWER",
    } });
    try {
      await expect(modules.seed(modules.prisma)).rejects.toThrow("dedicated fictional dataset");
      expect((await request("/auth/demo", undefined, { method: "POST" })).status).toBe(503);
      expect((await request("/incidents", first.token)).status).toBe(503);
    } finally { await modules.prisma.user.delete({ where: { id: other.id } }); }
  });

  test("responders can complete the workflow and competing transitions produce one audit event", async () => {
    modules.env.DEMO_MODE = false;
    let incidentId: string | undefined;
    try {
      const responder = await modules.sessions.createSession("c000000000000000000000003");
      const created = await request("/incidents", responder.token, { method: "POST", body: JSON.stringify({ title: "Integration-only workflow", severity: "SEV2" }) });
      expect(created.status).toBe(201);
      incidentId = (await created.json()).id;
      const path = `/incidents/${incidentId}`;
      expect((await request(`${path}/assign`, responder.token, { method: "PATCH", body: JSON.stringify({ userId: first.user.id }) })).status).toBe(409);
      expect((await request(`${path}/assign`, responder.token, { method: "PATCH", body: JSON.stringify({ userId: responder.user.id }) })).status).toBe(200);
      expect((await request(`${path}/comments`, responder.token, { method: "POST", body: JSON.stringify({ content: "Investigation note" }) })).status).toBe(201);
      const competing = await Promise.all([1, 2].map(() => request(`${path}/status`, responder.token, { method: "PATCH", body: JSON.stringify({ status: "INVESTIGATING" }) })));
      expect(competing.map((response) => response.status).sort()).toEqual([200, 409]);
      expect(await modules.prisma.incidentEvent.count({ where: { incidentId, type: "STATUS_CHANGED" } })).toBe(1);
      expect((await request(`${path}/status`, responder.token, { method: "PATCH", body: JSON.stringify({ status: "RESOLVED" }) })).status).toBe(409);
      for (const status of ["MITIGATING", "RESOLVING", "RESOLVED"]) {
        expect((await request(`${path}/status`, responder.token, { method: "PATCH", body: JSON.stringify({ status }) })).status).toBe(200);
      }
      const resolved = await (await request(path, responder.token)).json();
      expect(Date.parse(resolved.resolvedAt)).toBeGreaterThanOrEqual(Date.parse(resolved.createdAt));
      const reopen = await Promise.all([1, 2].map(() => request(`${path}/reopen`, responder.token, { method: "POST" })));
      expect(reopen.map((response) => response.status).sort()).toEqual([200, 409]);
      const reopened = await (await request(path, responder.token)).json();
      expect(reopened.status).toBe("OPEN");
      expect(reopened.resolvedAt).toBeNull();
      expect(await modules.prisma.incidentEvent.count({ where: { incidentId, message: { contains: "reopened" } } })).toBe(1);
      const comments = await (await request(`${path}/comments`, responder.token)).json();
      expect(comments.comments).toHaveLength(1);
    } finally {
      if (incidentId) await modules.prisma.incident.deleteMany({ where: { id: incidentId } });
      modules.env.DEMO_MODE = true;
    }
  });
});

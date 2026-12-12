import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { Worker } from "bullmq";
import { io, type Socket } from "socket.io-client";
import type { ExplanationJob } from "../src/ai/explanation.types.js";

const suite = process.env.RUN_INTEGRATION_TESTS === "true" ? describe : describe.skip;
suite("private workspaces with real database, Redis, sockets and OpenRouter transport mocks", () => {
  let server: Server;
  let worker: Worker<ExplanationJob>;
  let base: string;
  let modules: {
    prisma: typeof import("../src/lib/prisma.js").prisma;
    redis: typeof import("../src/lib/redis.js").rateLimitRedis;
    queue: ReturnType<typeof import("../src/queues/explanation.queue.js").getExplanationQueue>;
    closeQueue: typeof import("../src/queues/explanation.queue.js").closeExplanationQueue;
    closeNotifications: typeof import("../src/queues/notification.queue.js").closeNotificationQueue;
    sessions: typeof import("../src/services/session.service.js");
    socket: typeof import("../src/realtime/socket.js");
    env: typeof import("../src/config/env.js").env;
  };
  type Account = { token: string; user: { id: string; role: string; email: string }; workspace: { id: string; name: string } };
  let a: Account;
  let b: Account;
  let issueA: string;
  let issueB: string;
  const users: string[] = [];
  const workspaces: string[] = [];
  const sockets: Socket[] = [];
  const providerCalls: { model: string; messages: { content: string }[] }[] = [];
  let transportStatus = 200;
  const request = (path: string, token?: string, method = "GET", body?: unknown) => fetch(`${base}/api/v1${path}`, {
    method, headers: { "Content-Type": "application/json", "X-Proxy-Secret": "workspace-test-proxy-secret-32-characters", ...(token ? { Authorization: `Bearer ${token}` } : {}) }, ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const createIssue = async (account: Account, title: string) => {
    const response = await request("/incidents", account.token, "POST", { title, description: "Fictional isolation test: checkout errors after a release. Cause not confirmed.", severity: "SEV2" });
    expect(response.status).toBe(201); return (await response.json()).id as string;
  };
  async function waitFor(id: string, token: string, expected: string) {
    for (let attempt = 0; attempt < 100; attempt++) {
      const result = await (await request(`/incidents/${id}/explanation`, token)).json();
      if (result.status === expected) return result;
      await Bun.sleep(30);
    }
    throw new Error(`Explanation did not reach ${expected}`);
  }
  async function invite(admin: Account, target: Account, role: string) {
    const response = await request("/workspaces/invitations", admin.token, "POST", { email: target.user.email, role });
    expect(response.status).toBe(201);
    return (await response.json()).joinPath.split("#")[1] as string;
  }
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (process.env.NODE_ENV !== "test" || !url.pathname.endsWith("_test") || !["localhost", "127.0.0.1"].includes(url.hostname) || !process.env.REDIS_PREFIX?.startsWith("incident_test")) throw new Error("Use a local *_test database and incident_test Redis prefix.");
    Object.assign(process.env, { DEMO_MODE: "false", REGISTRATION_ENABLED: "true", REDIS_PREFIX: `${process.env.REDIS_PREFIX}_workspace_${crypto.randomUUID()}`, API_PROXY_SECRET: "workspace-test-proxy-secret-32-characters", AI_ENABLED: "true", AI_PROVIDER: "openrouter", OPENROUTER_API_KEY: "fake-openrouter-key-for-tests", AI_MODEL: "vendor/test-model:free", AI_TIMEOUT_MS: "500", AI_RATE_LIMIT_POINTS: "2", AI_DAILY_GENERATIONS: "2", AI_GLOBAL_DAILY_GENERATIONS: "4", RATE_LIMIT_POINTS: "10000", LOGIN_RATE_LIMIT_POINTS: "1000", NOTIFICATION_EMAIL_ENABLED: "false", SENTRY_DSN: "" });
    const [db, redis, queue, notifications, sessions, socket, config, { default: app }, processor, provider] = await Promise.all([
      import("../src/lib/prisma.js"), import("../src/lib/redis.js"), import("../src/queues/explanation.queue.js"), import("../src/queues/notification.queue.js"), import("../src/services/session.service.js"), import("../src/realtime/socket.js"), import("../src/config/env.js"), import("../src/app.js"), import("../src/workers/explanation.processor.js"), import("../src/ai/explanation.provider.js"),
    ]);
    modules = { prisma: db.prisma, redis: redis.rateLimitRedis, queue: queue.getExplanationQueue(), closeQueue: queue.closeExplanationQueue, closeNotifications: notifications.closeNotificationQueue, sessions, socket, env: config.env };
    if (modules.redis.status !== "ready") await new Promise<void>((resolve) => modules.redis.once("ready", resolve));
    const transport = (async (_url: string, options: RequestInit) => {
      const payload = JSON.parse(String(options.body)); providerCalls.push(payload);
      if (transportStatus !== 200) return Response.json({ error: { code: transportStatus, message: "private provider error" } }, { status: transportStatus });
      const result = await provider.generateExplanation(JSON.parse(payload.messages[1].content), { provider: "mock", model: "mock", timeoutMs: 100, mockScenario: "success", mockDelayMs: 0 });
      return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(result) } }] });
    }) as unknown as typeof fetch;
    worker = new Worker<ExplanationJob>("incident-explanations", processor.createExplanationProcessor(transport), { connection: { url: config.env.REDIS_URL, maxRetriesPerRequest: null }, prefix: config.env.REDIS_PREFIX, concurrency: 1 });
    await worker.waitUntilReady();
    server = createServer(app); socket.initializeSocket(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address(); if (!address || typeof address === "string") throw new Error("No test listener"); base = `http://127.0.0.1:${address.port}`;
    for (const name of ["Organization A", "Organization B"]) {
      const response = await request("/auth/register", undefined, "POST", { name, email: `workspace-${crypto.randomUUID()}@example.invalid`, password: "test-password-only-12345", workspaceName: name });
      expect(response.status).toBe(201); const account = await response.json();
      users.push(account.user.id); workspaces.push(account.workspace.id);
      if (!a) a = account; else b = account;
    }
    issueA = await createIssue(a, "Private issue A"); issueB = await createIssue(b, "Private issue B");
  }, 30_000);
  beforeEach(async () => {
    transportStatus = 200; providerCalls.length = 0;
    a.token = (await modules.sessions.createSession(a.user.id, false, a.workspace.id)).token;
    b.token = (await modules.sessions.createSession(b.user.id, false, b.workspace.id)).token;
    await modules.redis.set(`${modules.env.REDIS_PREFIX}:health:ai-worker`, "1", "EX", 30);
    const keys = await modules.redis.keys(`${modules.env.REDIS_PREFIX}:ai-*:*`); if (keys.length) await modules.redis.del(...keys);
  });
  afterAll(async () => {
    for (const client of sockets) client.disconnect();
    server?.closeAllConnections(); await worker?.close();
    if (!modules) return;
    await modules.socket.closeSocket();
    await modules.queue.obliterate({ force: true }); await modules.closeQueue(); await modules.closeNotifications();
    await modules.prisma.workspace.deleteMany({ where: { id: { in: workspaces } } });
    await modules.prisma.user.deleteMany({ where: { id: { in: users } } });
    const keys = await modules.redis.keys(`${modules.env.REDIS_PREFIX}:*`); if (keys.length) await modules.redis.del(...keys);
    await modules.redis.quit(); await modules.prisma.$disconnect();
  }, 15_000);

  test("signup creates a private admin workspace; credentials never expose the legacy global role", async () => {
    expect(a.user.role).toBe("ADMIN");
    expect((await modules.prisma.user.findUniqueOrThrow({ where: { id: a.user.id } })).role).toBe("VIEWER");
    const session = await (await request("/auth/session", a.token)).json();
    expect(session.user.role).toBe("ADMIN"); expect(session.workspace.id).toBe(a.workspace.id);
    expect((await request("/incidents")).status).toBe(401);
    expect((await request("/auth/demo", undefined, "POST")).status).toBe(404);
  });
  test("isolates lists, search, team members, aggregates and recent activity", async () => {
    const list = await (await request("/incidents", a.token)).json();
    expect(list.data.map((item: { id: string }) => item.id)).toEqual([issueA]);
    expect((await (await request("/incidents?search=Private%20issue%20B", a.token)).json()).pagination.total).toBe(0);
    const team = await (await request("/users", a.token)).json(); expect(team.users.map((item: { id: string }) => item.id)).toEqual([a.user.id]);
    expect((await request(`/users/${b.user.id}`, a.token)).status).toBe(404);
    const stats = await (await request("/incidents/stats", a.token)).json(); expect(stats.active).toBe(1);
    expect(stats.recentActivity.every((item: { incident: { id: string } }) => item.incident.id === issueA)).toBe(true);
  });
  test("rejects foreign IDs on every issue read, write, comment, timeline and AI path", async () => {
    for (const [suffix, method, body] of [["", "GET"], ["", "PUT", { title: "Cross-workspace attack" }], ["/status", "PATCH", { status: "INVESTIGATING" }], ["/assign", "PATCH", { userId: a.user.id }], ["/comments", "GET"], ["/comments", "POST", { content: "Cross-workspace note" }], ["/events", "GET"], ["/explanation", "GET"], ["/explanation", "POST"], ["/reopen", "POST"]] as const) {
      expect((await request(`/incidents/${issueB}${suffix}`, a.token, method, body)).status).toBe(404);
    }
    expect((await request(`/incidents/${issueA}/assign`, a.token, "PATCH", { userId: b.user.id })).status).toBe(404);
    expect(providerCalls).toHaveLength(0);
  });
  test("scopes notifications and denies a foreign notification receipt", async () => {
    expect((await request(`/incidents/${issueB}/assign`, b.token, "PATCH", { userId: b.user.id })).status).toBe(200);
    const list = await (await request("/notifications", b.token)).json(); const record = list.data[0]; expect(record).toBeDefined();
    expect((await request(`/notifications/${record.id}/read`, a.token, "PATCH")).status).toBe(404);
    expect((await (await request("/notifications", a.token)).json()).data).toHaveLength(0);
  });
  test("OpenRouter runs through the queue, saves and caches output, with per-workspace and shared budgets", async () => {
    const before = await request(`/incidents/${issueA}/explanation`, a.token, "POST"); expect(before.status).toBe(202);
    const result = await waitFor(issueA, a.token, "ready"); expect(result.provider).toBe("openrouter"); expect(result.model).toBe("vendor/test-model:free");
    expect(providerCalls).toHaveLength(1); expect(providerCalls[0]!.messages[1]!.content).not.toContain("Private issue B");
    expect((await request(`/incidents/${issueA}/explanation`, a.token, "POST")).status).toBe(200); expect(providerCalls).toHaveLength(1);
    await modules.redis.set(`${modules.env.REDIS_PREFIX}:ai-daily:workspace-${a.workspace.id}`, "2", "EX", 60);
    const extra = await createIssue(a, "Budget test issue");
    expect((await request(`/incidents/${extra}/explanation`, a.token, "POST")).status).toBe(429);
    expect((await request(`/incidents/${issueB}/explanation`, b.token, "POST")).status).toBe(202); await waitFor(issueB, b.token, "ready");
    await modules.redis.set(`${modules.env.REDIS_PREFIX}:ai-global-daily:all-workspaces`, "4", "EX", 60);
    const extraB = await createIssue(b, "Shared budget test"); expect((await request(`/incidents/${extraB}/explanation`, b.token, "POST")).status).toBe(429);
    expect((await request(`/incidents/${issueA}/explanation`, a.token, "POST")).status).toBe(200);
  });
  test("exhausted OpenRouter credits fail once, show a safe message, and do not save an answer", async () => {
    transportStatus = 402; const id = await createIssue(a, "Credit exhaustion test");
    expect((await request(`/incidents/${id}/explanation`, a.token, "POST")).status).toBe(202);
    const result = await waitFor(id, a.token, "failed"); expect(result.record.errorCode).toBe("AI_CREDITS_EXHAUSTED"); expect(result.record.result).toBeNull(); expect(result.record.errorMessage).not.toContain("private provider"); expect(providerCalls).toHaveLength(1);
  });
  test("invitations are email-bound, single-use and hashed; switching rotates the session and respects membership roles", async () => {
    expect((await request(`/workspaces/${b.workspace.id}/switch`, a.token, "POST")).status).toBe(403);
    const token = await invite(b, a, "VIEWER");
    expect(await modules.prisma.workspaceInvite.findUnique({ where: { tokenHash: token } })).toBeNull();
    expect((await request("/workspaces/invitations/accept", b.token, "POST", { token })).status).toBe(400);
    const joined = await request("/workspaces/invitations/accept", a.token, "POST", { token }); expect(joined.status).toBe(200); const session = await joined.json();
    expect(session.user.role).toBe("VIEWER"); expect(session.workspace.id).toBe(b.workspace.id);
    expect((await request("/incidents", a.token)).status).toBe(401);
    expect((await request("/incidents", session.token, "POST", { title: "Denied" })).status).toBe(403);
    expect((await request("/workspaces/invitations/accept", session.token, "POST", { token })).status).toBe(400);
    expect((await request("/workspaces/invitations", session.token, "POST", { email: "other@example.invalid", role: "ADMIN" })).status).toBe(403);
  });
  test("invitation registration works with public signup closed and cannot reuse or claim another email", async () => {
    modules.env.REGISTRATION_ENABLED = false;
    const email = `invited-${crypto.randomUUID()}@example.invalid`;
    const invitation = await (await request("/workspaces/invitations", a.token, "POST", { email, role: "RESPONDER" })).json(); const token = invitation.joinPath.split("#")[1];
    const body = { name: "Invited responder", email, password: "test-password-only-12345" };
    try {
      expect((await request("/auth/register", undefined, "POST", body)).status).toBe(403);
      expect((await request("/auth/register", undefined, "POST", { ...body, email: `wrong-${email}`, inviteToken: token })).status).toBe(400);
      expect(await modules.prisma.user.findUnique({ where: { email: `wrong-${email}` } })).toBeNull();
      const response = await request("/auth/register", undefined, "POST", { ...body, inviteToken: token }); expect(response.status).toBe(201); const account = await response.json(); users.push(account.user.id);
      expect(account.workspace.id).toBe(a.workspace.id); expect(account.user.role).toBe("RESPONDER");
    } finally { modules.env.REGISTRATION_ENABLED = true; }
  });
  test("membership removal revokes access and leaves the last admin protected", async () => {
    expect((await request(`/workspaces/members/${a.user.id}`, a.token, "DELETE")).status).toBe(409);
    expect((await request(`/workspaces/members/${a.user.id}`, a.token, "PATCH", { role: "VIEWER" })).status).toBe(409);
    const viewerSession = await modules.sessions.createSession(a.user.id, false, b.workspace.id);
    expect((await request(`/workspaces/members/${a.user.id}`, b.token, "DELETE")).status).toBe(200);
    expect((await request("/incidents", viewerSession.token)).status).toBe(401);
    expect((await request("/incidents", a.token)).status).toBe(200);
  });
  test("realtime issue updates reach only the active workspace", async () => {
    for (const account of [a, b]) {
      const { ticket } = await (await request("/auth/realtime-ticket", account.token, "POST")).json();
      const client = io(base, { transports: ["websocket"], auth: { ticket }, reconnection: false, autoConnect: false }); sockets.push(client);
      await new Promise<void>((resolve, reject) => { const timer = setTimeout(() => reject(new Error("Socket timed out")), 2000); client.once("connect", () => { clearTimeout(timer); resolve(); }); client.once("connect_error", reject); client.connect(); });
    }
    const [socketA, socketB] = sockets.slice(-2); let foreignEvents = 0; socketB!.on("incident.created", () => foreignEvents++);
    const received = new Promise<{ workspaceId: string }>((resolve) => socketA!.once("incident.created", resolve));
    await createIssue(a, "Socket isolation test"); expect((await received).workspaceId).toBe(a.workspace.id);
    await Bun.sleep(100); expect(foreignEvents).toBe(0);
    for (const client of sockets) client.disconnect();
  });
  test("concurrent traffic keeps organizations isolated", async () => {
    const results = await Promise.all(Array.from({ length: 40 }, async (_, index) => {
      const account = index % 2 ? a : b;
      const response = await request("/incidents?limit=100", account.token);
      expect(response.status).toBe(200);
      const payload = await response.json();
      expect(payload.data.every((issue: { workspaceId: string }) => issue.workspaceId === account.workspace.id)).toBe(true);
      return payload.pagination.total;
    }));
    expect(results.every((total) => total > 0)).toBe(true);
  });
  test("competing admin demotions cannot leave a workspace without an admin", async () => {
    const token = await invite(a, b, "ADMIN");
    const joined = await (await request("/workspaces/invitations/accept", b.token, "POST", { token })).json();
    try {
      const responses = await Promise.all([
        request(`/workspaces/members/${a.user.id}`, a.token, "PATCH", { role: "VIEWER" }),
        request(`/workspaces/members/${b.user.id}`, joined.token, "PATCH", { role: "VIEWER" }),
      ]);
      expect(responses.filter((response) => response.status === 200)).toHaveLength(1);
      expect(await modules.prisma.workspaceMember.count({ where: { workspaceId: a.workspace.id, role: "ADMIN" } })).toBe(1);
    } finally {
      await modules.prisma.workspaceMember.update({ where: { workspaceId_userId: { workspaceId: a.workspace.id, userId: a.user.id } }, data: { role: "ADMIN" } });
    }
  });
  test("an account removed from its last team can sign in again without regaining that team's data", async () => {
    const email = `removed-${crypto.randomUUID()}@example.invalid`;
    const invitation = await (await request("/workspaces/invitations", a.token, "POST", { email, role: "VIEWER" })).json();
    const created = await request("/auth/register", undefined, "POST", { name: "Removed viewer", email, password: "test-password-only-12345", inviteToken: invitation.joinPath.split("#")[1] });
    expect(created.status).toBe(201); const account = await created.json(); users.push(account.user.id);
    expect((await request(`/workspaces/members/${account.user.id}`, a.token, "DELETE")).status).toBe(200);
    expect((await request("/incidents", account.token)).status).toBe(401);
    const login = await request("/auth/login", undefined, "POST", { email, password: "test-password-only-12345" });
    expect(login.status).toBe(200); const fresh = await login.json(); workspaces.push(fresh.workspace.id);
    expect(fresh.workspace.id).not.toBe(a.workspace.id);
    expect((await request(`/incidents/${issueA}`, fresh.token)).status).toBe(404);
    expect((await (await request("/incidents", fresh.token)).json()).data).toHaveLength(0);
  });
  test("demoting an assigned responder unassigns their issue, audits the admin and notifies its workspace", async () => {
    const email = `assigned-${crypto.randomUUID()}@example.invalid`;
    const invitation = await (await request("/workspaces/invitations", a.token, "POST", { email, role: "RESPONDER" })).json();
    const registered = await request("/auth/register", undefined, "POST", { name: "Assigned responder", email, password: "test-password-only-12345", inviteToken: invitation.joinPath.split("#")[1] });
    expect(registered.status).toBe(201); const account = await registered.json(); users.push(account.user.id);
    expect((await request(`/incidents/${issueA}/assign`, a.token, "PATCH", { userId: account.user.id })).status).toBe(200);
    const { ticket } = await (await request("/auth/realtime-ticket", a.token, "POST")).json();
    const client = io(base, { transports: ["websocket"], auth: { ticket }, reconnection: false, autoConnect: false }); sockets.push(client);
    await new Promise<void>((resolve, reject) => { client.once("connect", resolve); client.once("connect_error", reject); client.connect(); });
    const update = new Promise<{ incidentId: string; workspaceId: string }>((resolve) => client.once("incident.updated", resolve));
    expect((await request(`/workspaces/members/${account.user.id}`, a.token, "PATCH", { role: "VIEWER" })).status).toBe(200);
    expect(await update).toMatchObject({ incidentId: issueA, workspaceId: a.workspace.id });
    expect((await modules.prisma.incident.findUniqueOrThrow({ where: { id: issueA } })).assignedToId).toBeNull();
    expect(await modules.prisma.incidentEvent.count({ where: { incidentId: issueA, type: "UNASSIGNED", userId: a.user.id } })).toBeGreaterThan(0);
    expect((await request("/incidents", account.token)).status).toBe(401);
    client.disconnect();
  });
});

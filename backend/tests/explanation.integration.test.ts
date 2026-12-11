import { afterAll, beforeAll, beforeEach, describe, expect, test } from "bun:test";
import { createServer, type Server } from "node:http";
import { Worker } from "bullmq";
import type { ExplanationJob } from "../src/ai/explanation.types.js";

const suite = process.env.RUN_INTEGRATION_TESTS === "true" ? describe : describe.skip;
suite("incident explanations with real PostgreSQL, Redis, queue and mocked AI", () => {
  let server: Server;
  let worker: Worker<ExplanationJob>;
  let base: string;
  let token: string;
  let modules: {
    prisma: typeof import("../src/lib/prisma.js").prisma;
    redis: typeof import("../src/lib/redis.js").rateLimitRedis;
    queue: ReturnType<typeof import("../src/queues/explanation.queue.js").getExplanationQueue>;
    closeQueue: typeof import("../src/queues/explanation.queue.js").closeExplanationQueue;
    closeNotificationQueue: typeof import("../src/queues/notification.queue.js").closeNotificationQueue;
    env: typeof import("../src/config/env.js").env;
  };
  const id = "c000000000000000000000101";
  const request = (path: string, method = "GET", credential: string | undefined = token) => fetch(`${base}/api/v1${path}`, {
    method, headers: { "Content-Type": "application/json", "X-Proxy-Secret": "ai-test-proxy-secret-32-characters", ...(credential ? { Authorization: `Bearer ${credential}` } : {}) },
  });
  const start = () => request(`/incidents/${id}/explanation`, "POST");
  const status = () => request(`/incidents/${id}/explanation`).then((response) => response.json());
  async function waitFor(expected: string) {
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const result = await status();
      if (result.status === expected) return result;
      await Bun.sleep(30);
    }
    throw new Error(`Explanation did not reach ${expected}: ${JSON.stringify(await status())}`);
  }

  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (process.env.NODE_ENV !== "test" || process.env.DEMO_MODE !== "true" || !url.pathname.endsWith("_test") || !["localhost", "127.0.0.1"].includes(url.hostname) || !process.env.REDIS_PREFIX?.startsWith("incident_test")) {
      throw new Error("AI integration tests require NODE_ENV=test, DEMO_MODE=true, a local *_test database and incident_test Redis namespace.");
    }
    Object.assign(process.env, {
      REDIS_PREFIX: `${process.env.REDIS_PREFIX}_ai_${crypto.randomUUID()}`,
      AI_ENABLED: "true", AI_PROVIDER: "mock", GROQ_API_KEY: "", AI_MOCK_SCENARIO: "success",
      AI_MOCK_DELAY_MS: "100", AI_TIMEOUT_MS: "500", AI_RATE_LIMIT_POINTS: "3",
      RATE_LIMIT_POINTS: "10000", API_PROXY_SECRET: "ai-test-proxy-secret-32-characters", SENTRY_DSN: "",
    });
    const [{ prisma }, redis, queue, notification, { env }, { seedDemo }, sessions, { default: app }, { processExplanation }] = await Promise.all([
      import("../src/lib/prisma.js"), import("../src/lib/redis.js"), import("../src/queues/explanation.queue.js"),
      import("../src/queues/notification.queue.js"), import("../src/config/env.js"), import("../src/demo/seed.js"),
      import("../src/services/session.service.js"), import("../src/app.js"), import("../src/workers/explanation.processor.js"),
    ]);
    modules = { prisma, redis: redis.rateLimitRedis, queue: queue.getExplanationQueue(), closeQueue: queue.closeExplanationQueue, closeNotificationQueue: notification.closeNotificationQueue, env };
    if (modules.redis.status !== "ready") await new Promise<void>((resolve) => modules.redis.once("ready", resolve));
    await seedDemo(prisma);
    token = (await sessions.createSession("c000000000000000000000001", true)).token;
    worker = new Worker<ExplanationJob>("incident-explanations", processExplanation, { connection: { url: env.REDIS_URL, maxRetriesPerRequest: null }, prefix: env.REDIS_PREFIX, concurrency: 1 });
    await worker.waitUntilReady();
    server = createServer(app);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No test listener");
    base = `http://127.0.0.1:${address.port}`;
  }, 30_000);

  beforeEach(async () => {
    modules.env.AI_ENABLED = true;
    modules.env.AI_MOCK_SCENARIO = "success";
    modules.env.AI_MOCK_DELAY_MS = 100;
    modules.env.AI_TIMEOUT_MS = 500;
    await modules.redis.set(`${modules.env.REDIS_PREFIX}:health:ai-worker`, "1", "EX", 30);
    const keys = await modules.redis.keys(`${modules.env.REDIS_PREFIX}:ai-*:*`);
    if (keys.length) await modules.redis.del(...keys);
    await modules.prisma.incident.update({ where: { id }, data: { description: `Fictional test context ${crypto.randomUUID()}: checkout requests failed after a release.` } });
  });

  afterAll(async () => {
    server?.closeAllConnections();
    if (server?.listening) await new Promise<void>((resolve) => server.close(() => resolve()));
    await worker?.close();
    if (!modules) return;
    await modules.queue.obliterate({ force: true });
    await modules.closeQueue();
    await modules.closeNotificationQueue();
    await modules.redis.quit();
    await modules.prisma.$disconnect();
  }, 15_000);

  test("requires authentication and preserves demo incident write protection", async () => {
    expect((await request(`/incidents/${id}/explanation`, "GET", "")).status).toBe(401);
    expect((await request(`/incidents/${id}/explanation`, "POST", "")).status).toBe(401);
    expect((await request(`/incidents/${id}/status`, "PATCH")).status).toBe(403);
    expect((await request(`/incidents/${id}/explanation/force`, "POST")).status).toBe(403);
    expect((await request("/incidents/not-valid/explanation", "GET")).status).toBe(400);
    expect((await request("/incidents/c000000000000000000009999/explanation", "POST")).status).toBe(404);
  });

  test("deduplicates simultaneous submissions, saves grounded output, and reuses cached results", async () => {
    const before = await modules.prisma.incident.findUniqueOrThrow({ where: { id }, include: { _count: { select: { comments: true, events: true } } } });
    const responses = await Promise.all([start(), start()]);
    expect(responses.every((response) => [200, 202].includes(response.status))).toBe(true);
    const [first, second] = await Promise.all(responses.map((response) => response.json()));
    expect(first.id).toBe(second.id);
    expect(await modules.redis.get(`${modules.env.REDIS_PREFIX}:ai-daily:workspace-c000000000000000000000900`)).toBe("1");
    const ready = await waitFor("ready");
    expect(ready.provider).toBe("mock");
    expect(ready.record.result.explanation.summary.text).toContain("Checkout errors");
    expect(ready.record.result.explanation.summary.evidenceIds).toEqual(["incident"]);
    expect(ready.record.result.evidence.every((item: Record<string, unknown>) => !("email" in item) && !("user" in item))).toBe(true);
    const job = await modules.queue.getJob(first.id);
    await Bun.sleep(50);
    expect(job && (await job.getState())).toBe("completed");
    expect((await modules.queue.getJob(first.id))?.attemptsMade).toBe(1);
    const cached = await start();
    expect(cached.status).toBe(200);
    expect(await cached.json()).toEqual({ id: first.id, cached: true });
    expect(await modules.prisma.incident.findUniqueOrThrow({ where: { id }, include: { _count: { select: { comments: true, events: true } } } })).toEqual(before);
  });

  test("detects edited comments without relying on the parent incident timestamp", async () => {
    await start();
    const previous = await waitFor("ready");
    const comment = await modules.prisma.incidentComment.findFirstOrThrow({ where: { incidentId: id } });
    await modules.prisma.incidentComment.update({ where: { id: comment.id }, data: { content: `Updated fictional note ${crypto.randomUUID()}` } });
    expect((await status()).stale).toBe(true);
    const response = await start();
    expect(response.status).toBe(202);
    const fresh = await waitFor("ready");
    expect(fresh.record.id).not.toBe(previous.record.id);
    expect(fresh.stale).toBe(false);
  });

  test("recovers a queued record when enqueueing was interrupted", async () => {
    await worker.pause();
    try {
      const initial = await (await start()).json();
      const job = await modules.queue.getJob(initial.id);
      await job!.remove();
      const retry = await start();
      expect(retry.status).toBe(202);
      expect((await retry.json()).id).toBe(initial.id);
    } finally { await worker.resume(); }
    expect((await waitFor("ready")).record.result).toBeDefined();
  });

  test.each([
    ["invalid_output", "AI_INVALID_OUTPUT", 1], ["rate_limit", "AI_RATE_LIMITED", 1],
    ["timeout", "AI_TIMEOUT", 2], ["unavailable", "AI_UNAVAILABLE", 2],
  ] as const)("handles %s with bounded retries", async (scenario, code, attempts) => {
    modules.env.AI_MOCK_SCENARIO = scenario;
    expect((await start()).status).toBe(202);
    const failed = await waitFor("failed");
    expect(failed.record.errorCode).toBe(code);
    expect(failed.record.errorMessage).toBeTruthy();
    expect(failed.record.result).toBeNull();
    const job = await modules.queue.getJob(failed.record.id);
    await Bun.sleep(50);
    expect((await modules.queue.getJob(job!.id!))?.attemptsMade).toBe(attempts);
  }, 10_000);

  test("explicit retry of a failed job resets its attempt budget and can succeed", async () => {
    modules.env.AI_MOCK_DELAY_MS = 600;
    await start();
    const failed = await waitFor("failed");
    modules.env.AI_MOCK_DELAY_MS = 0;
    expect((await start()).status).toBe(202);
    const ready = await waitFor("ready");
    expect(ready.record.id).toBe(failed.record.id);
    expect(ready.record.errorCode).toBeNull();
  }, 10_000);

  test("refuses generation while disabled or the AI worker is unavailable", async () => {
    modules.env.AI_ENABLED = false;
    expect((await status()).status).toBe("disabled");
    expect((await start()).status).toBe(409);
    modules.env.AI_ENABLED = true;
    await modules.redis.del(`${modules.env.REDIS_PREFIX}:health:ai-worker`);
    expect((await start()).status).toBe(503);
    expect((await status()).workerAvailable).toBe(false);
  });

  test("enforces a shared generation budget and still serves cached results", async () => {
    await start();
    await waitFor("ready");
    for (const other of [102, 103]) {
      expect((await request(`/incidents/c${String(other).padStart(24, "0")}/explanation`, "POST")).status).toBe(202);
    }
    expect((await request("/incidents/c000000000000000000000104/explanation", "POST")).status).toBe(429);
    expect((await start()).status).toBe(200);
  });

  test("daily allowance blocks new jobs while saved results stay available", async () => {
    await start();
    await waitFor("ready");
    await modules.prisma.incident.update({ where: { id: "c000000000000000000000104" }, data: { description: `Uncached daily-budget fixture ${crypto.randomUUID()}` } });
    await modules.redis.set(`${modules.env.REDIS_PREFIX}:ai-daily:workspace-c000000000000000000000900`, String(modules.env.AI_DAILY_GENERATIONS), "EX", 60);
    const denied = await request("/incidents/c000000000000000000000104/explanation", "POST");
    expect(denied.status).toBe(429);
    expect((await denied.json()).error.code).toBe("AI_DAILY_LIMIT");
    expect((await start()).status).toBe(200);
    const other = await (await request("/incidents/c000000000000000000000104/explanation")).json();
    expect(other.status).toBe("failed");
    expect(other.record.errorCode).toBe("AI_DAILY_LIMIT");
  });

  test("cleanup removes expired sessions, receipts and terminal results, preserving pending work", async () => {
    const { cleanExpiredRecords } = await import("../src/services/maintenance.service.js");
    const now = new Date();
    const old = new Date(now.getTime() - 10 * 86_400_000);
    const expired = await modules.prisma.authSession.create({ data: {
      workspaceId: "c000000000000000000000900", tokenHash: crypto.randomUUID(), userId: "c000000000000000000000001", isDemo: true, expiresAt: old,
    } });
    const fresh = await modules.prisma.authSession.create({ data: {
      workspaceId: "c000000000000000000000900", tokenHash: crypto.randomUUID(), userId: expired.userId, isDemo: true, expiresAt: new Date(now.getTime() + 60_000),
    } });
    const notification = await modules.prisma.notification.findFirstOrThrow();
    await modules.prisma.notificationReceipt.create({ data: { sessionId: expired.id, notificationId: notification.id } });
    const baseRecord = { incidentId: id, provider: "mock", model: "cleanup-test", promptVersion: "v1", updatedAt: old };
    const ready = await modules.prisma.incidentExplanation.create({ data: { ...baseRecord, sourceHash: crypto.randomUUID(), status: "READY" } });
    const queued = await modules.prisma.incidentExplanation.create({ data: { ...baseRecord, sourceHash: crypto.randomUUID(), status: "QUEUED" } });
    try {
      const counts = await cleanExpiredRecords(now);
      expect(counts.sessions).toBeGreaterThanOrEqual(1);
      expect(counts.explanations).toBeGreaterThanOrEqual(1);
      expect(await modules.prisma.authSession.findUnique({ where: { id: expired.id } })).toBeNull();
      expect(await modules.prisma.notificationReceipt.count({ where: { sessionId: expired.id } })).toBe(0);
      expect(await modules.prisma.authSession.findUnique({ where: { id: fresh.id } })).not.toBeNull();
      expect(await modules.prisma.incidentExplanation.findUnique({ where: { id: ready.id } })).toBeNull();
      expect(await modules.prisma.incidentExplanation.findUnique({ where: { id: queued.id } })).not.toBeNull();
    } finally {
      await modules.prisma.authSession.deleteMany({ where: { id: { in: [expired.id, fresh.id] } } });
      await modules.prisma.incidentExplanation.deleteMany({ where: { id: { in: [ready.id, queued.id] } } });
    }
  });
});

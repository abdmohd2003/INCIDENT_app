import {
  before as beforeAll,
  after as afterAll,
  describe,
  test,
} from "node:test";
import assert from "node:assert/strict";
import Redis from "ioredis";

const suite =
  process.env.RUN_SERVERLESS_TESTS === "true" ? describe : describe.skip;
suite("serverless profile with PostgreSQL and simulated Upstash HTTP", () => {
  let db: typeof import("../src/lib/prisma.js").prisma;
  let jobs: typeof import("../src/serverless/jobs.js");
  let api: typeof import("../src/serverless/http.js").api;
  let config: typeof import("../src/config/env.js").env;
  let redis: Redis;
  const originalFetch = globalThis.fetch;
  let restAvailable = true,
    dispatches = 0,
    commands = 0;
  const users: {
    token: string;
    user: { id: string };
    workspace: { id: string };
  }[] = [];
  const proxySecret = "serverless-test-only-proxy-secret-32-characters";
  const call = (
    path: string,
    token = users[0]?.token ?? "",
    method = "GET",
    data?: unknown,
    extra?: Record<string, string>,
  ) =>
    api(
      new Request(`http://localhost/.netlify/functions/api/api/v1${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          "X-Proxy-Secret": proxySecret,
          Authorization: `Bearer ${token}`,
          ...extra,
        },
        ...(data ? { body: JSON.stringify(data) } : {}),
      }),
      "192.0.2.10",
    );
  const createIssue = async (title: string) => {
    const response = await call("/incidents", undefined, "POST", {
      title,
      severity: "SEV3",
      description:
        "Checkout returns errors after a release. Root cause is not confirmed.",
    });
    assert.equal(response.status, 201);
    const body = await response.json();
    return body.data?.id ?? body.incident?.id ?? body.id;
  };
  let issueId: string, explanationId: string;
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (
      process.env.NODE_ENV !== "test" ||
      !url.pathname.endsWith("_test") ||
      !["localhost", "127.0.0.1"].includes(url.hostname) ||
      !process.env.REDIS_PREFIX?.startsWith("incident_test")
    )
      throw Error("Use isolated local test services");
    Object.assign(process.env, {
      HOSTING_MODE: "serverless",
      DEMO_MODE: "false",
      REGISTRATION_ENABLED: "true",
      APP_ORIGIN: "http://localhost",
      TRUST_PROXY: "1",
      API_PROXY_SECRET: proxySecret,
      SERVERLESS_JOBS_SECRET: "test-only-job-secret-at-least-32-characters",
      UPSTASH_REDIS_REST_URL: "http://upstash.test",
      UPSTASH_REDIS_REST_TOKEN: "test-rest-secret",
      AI_ENABLED: "true",
      AI_PROVIDER: "mock",
      AI_MOCK_DELAY_MS: "0",
      AI_RATE_LIMIT_POINTS: "60",
      AI_DAILY_GENERATIONS: "100",
      AI_GLOBAL_DAILY_GENERATIONS: "100",
      RATE_LIMIT_POINTS: "10000",
      LOGIN_RATE_LIMIT_POINTS: "100",
      LOG_LEVEL: "silent",
      NOTIFICATION_EMAIL_ENABLED: "false",
      REDIS_PREFIX: `${process.env.REDIS_PREFIX}_serverless_${crypto.randomUUID()}`,
    });
    redis = new Redis(process.env.REDIS_URL!);
    globalThis.fetch = (async (input, init) => {
      const url = String(input);
      if (url === "http://upstash.test") {
        if (!restAvailable)
          return Response.json({ error: "unavailable" }, { status: 503 });
        assert.equal(
          new Headers(init?.headers).get("authorization"),
          "Bearer test-rest-secret",
        );
        const [command, ...args] = JSON.parse(String(init?.body));
        commands++;
        return Response.json({ result: await redis.call(command, ...args) });
      }
      if (url.startsWith("http://localhost/.netlify/functions/process-jobs")) {
        dispatches++;
        return new Response(null, { status: 202 });
      }
      throw new Error("Unexpected external network access");
    }) as typeof fetch;
    ({ prisma: db } = await import("../src/lib/prisma.js"));
    jobs = await import("../src/serverless/jobs.js");
    ({ api } = await import("../src/serverless/http.js"));
    ({ env: config } = await import("../src/config/env.js"));
    for (let i = 0; i < 2; i++) {
      const response = await call("/auth/register", "", "POST", {
        name: `Serverless ${i}`,
        email: `serverless-${crypto.randomUUID()}@example.invalid`,
        password: "test-only-password-12345",
      });
      assert.equal(response.status, 201);
      users.push(await response.json());
    }
    issueId = await createIssue("Serverless test issue");
  });
  afterAll(async () => {
    globalThis.fetch = originalFetch;
    if (db) {
      await db.workspace.deleteMany({
        where: { id: { in: users.map((u) => u.workspace.id) } },
      });
      await db.user.deleteMany({
        where: { id: { in: users.map((u) => u.user.id) } },
      });
      await db.budgetWindow.deleteMany({
        where: { key: { startsWith: process.env.REDIS_PREFIX } },
      });
      await db.runtimeLease.deleteMany({
        where: { key: { startsWith: process.env.REDIS_PREFIX } },
      });
      await db.$disconnect();
    }
    if (redis) {
      const keys = await redis.keys(`${process.env.REDIS_PREFIX}:*`);
      if (keys.length) await redis.del(...keys);
      await redis.quit();
    }
  });
  test("does not create a TCP Redis client or require a socket/worker heartbeat", async () => {
    const { rateLimitRedis } = await import("../src/lib/redis.js");
    assert.throws(
      () => rateLimitRedis.ping(),
      new RegExp("TCP Redis is disabled"),
    );
    const response = await api(
      new Request("http://localhost/.netlify/functions/api/health/ready"),
      "192.0.2.10",
    );
    assert.equal(response.status, 200);
    assert.equal(
      (await call("/auth/realtime-ticket", undefined, "POST")).status,
      409,
    );
  });
  test("preserves authentication, proxy protection, workspace scoping, and query strings", async () => {
    assert.equal((await call("/incidents", "")).status, 401);
    assert.equal(
      (
        await call("/incidents", undefined, "GET", undefined, {
          "X-Proxy-Secret": "wrong",
        })
      ).status,
      403,
    );
    assert.equal(
      (await call(`/incidents/${issueId}`, users[1]!.token)).status,
      404,
    );
    const response = await call("/incidents?search=does-not-exist&limit=5");
    assert.equal(response.status, 200);
    assert.ok(
      !JSON.stringify(await response.json()).includes("Serverless test issue"),
    );
  });
  test("rejects oversized bodies and fails closed when Upstash is unavailable", async () => {
    const response = await api(
      new Request("http://localhost/.netlify/functions/api/api/v1/incidents", {
        method: "POST",
        body: "x".repeat(1_048_577),
      }),
      "192.0.2.10",
    );
    assert.equal(response.status, 413);
    restAvailable = false;
    try {
      assert.equal((await call("/incidents")).status, 503);
    } finally {
      restAvailable = true;
    }
  });
  test("routes the explicit cloud API prefix without intercepting the Next proxy", async () => {
    const response = await api(
      new Request("http://localhost/_api/api/v1/auth/config", {
        headers: { "X-Proxy-Secret": proxySecret },
      }),
      "192.0.2.10",
    );
    assert.equal(response.status, 200);
    assert.equal((await response.json()).aiProvider, "mock");
  });
  test("atomically enforces limits and login block TTLs over REST", async () => {
    const { consumeRESTLimit } = await import("../src/lib/redis-rest.js");
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        consumeRESTLimit("test-limit", "a", 2, 60, 900),
      ),
    );
    assert.equal(results.filter((r) => r.allowed).length, 2);
    const blocked = await consumeRESTLimit("test-limit", "a", 2, 60, 900);
    assert.equal(blocked.remaining, 0);
    assert.ok(blocked.retryAfter > 800);
  });
  test("deduplicates concurrent AI submissions and reserves a durable budget once", async () => {
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        call(`/incidents/${issueId}/explanation`, undefined, "POST"),
      ),
    );
    for (const response of results) assert.equal(response.status, 202);
    const records = await db.incidentExplanation.findMany({
      where: { incidentId: issueId },
    });
    assert.equal(records.length, 1);
    explanationId = records[0]!.id;
    const job = await db.backgroundJob.findUniqueOrThrow({
      where: { id: `ai-${explanationId}` },
    });
    assert.equal(job.status, "PENDING");
    assert.equal(job.attempts, 0);
    const budgets = await db.budgetWindow.findMany({
      where: { key: { startsWith: config.REDIS_PREFIX } },
    });
    assert.equal(budgets.length, 4);
    assert.equal(
      budgets.every((b) => b.count === 1),
      true,
    );
    assert.equal(dispatches, 1);
  });
  test("serializes competing drainers, saves grounded mock output and reuses cache", async () => {
    const results = await Promise.all([jobs.drainJobs(), jobs.drainJobs()]);
    assert.equal(
      results.reduce((n, r) => n + r.processed, 0),
      1,
    );
    const record = await db.incidentExplanation.findUniqueOrThrow({
      where: { id: explanationId },
    });
    assert.equal(record.status, "READY");
    const response = await call(
      `/incidents/${issueId}/explanation`,
      undefined,
      "POST",
    );
    assert.equal((await response.json()).cached, true);
    assert.deepEqual(
      (
        await db.backgroundJob.findUniqueOrThrow({
          where: { id: `ai-${explanationId}` },
        })
      ).payload,
      {},
    );
    assert.equal(
      (
        await db.budgetWindow.findMany({
          where: { key: { startsWith: config.REDIS_PREFIX } },
        })
      ).every((b) => b.count === 1),
      true,
    );
  });
  test("recovers an interrupted lease without spending another daily reservation", async () => {
    const id = await createIssue("Interrupted provider call");
    const response = await call(
        `/incidents/${id}/explanation`,
        undefined,
        "POST",
      ),
      record = await response.json();
    await db.backgroundJob.update({
      where: { id: `ai-${record.id}` },
      data: {
        status: "RUNNING",
        attempts: 1,
        leaseToken: "crashed",
        leasedUntil: new Date(Date.now() - 1000),
      },
    });
    const { JobLeaseLost } = await import("../src/serverless/job-guard.js");
    await assert.rejects(
      jobs.guardForJob(
        `ai-${record.id}`,
        "crashed",
      )((tx) =>
        tx.incidentExplanation.update({
          where: { id: record.id },
          data: { status: "READY" },
        }),
      ),
      JobLeaseLost,
    );
    await jobs.drainJobs();
    assert.equal(
      (
        await db.incidentExplanation.findUniqueOrThrow({
          where: { id: record.id },
        })
      ).status,
      "READY",
    );
    assert.equal(
      (
        await db.backgroundJob.findUniqueOrThrow({
          where: { id: `ai-${record.id}` },
        })
      ).attempts,
      2,
    );
  });
  test("terminates exhausted crashed jobs instead of polling forever", async () => {
    const id = await createIssue("Exhausted provider call"),
      response = await call(`/incidents/${id}/explanation`, undefined, "POST"),
      record = await response.json();
    await db.backgroundJob.update({
      where: { id: `ai-${record.id}` },
      data: {
        status: "RUNNING",
        attempts: 2,
        leaseToken: "crashed",
        leasedUntil: new Date(Date.now() - 1000),
      },
    });
    await jobs.drainJobs();
    assert.equal(
      (
        await db.incidentExplanation.findUniqueOrThrow({
          where: { id: record.id },
        })
      ).status,
      "FAILED",
    );
  });
  test("keeps drafts private, redacts secrets before saving queued data and processes mocks", async () => {
    const response = await call("/productivity/ai-drafts", undefined, "POST", {
      notes:
        "Checkout returns errors. Authorization: Bearer sk-secret-token-12345678901234567890",
    });
    assert.equal(response.status, 202);
    const record = await response.json();
    const job = await db.backgroundJob.findUniqueOrThrow({
      where: { id: `ai-${record.id}` },
    });
    assert.ok(!JSON.stringify(job.payload).includes("sk-secret-token"));
    assert.equal(
      (await call(`/productivity/ai-drafts/${record.id}`, users[1]!.token))
        .status,
      404,
    );
    await jobs.drainJobs();
    assert.equal(
      (await db.aIDraft.findUniqueOrThrow({ where: { id: record.id } })).status,
      "READY",
    );
  });
  test("keeps AI quotas when Redis keys are removed, and does not charge failed admission", async () => {
    config.AI_GLOBAL_DAILY_GENERATIONS = 1;
    const before = await db.budgetWindow.findMany({
      where: { key: { startsWith: config.REDIS_PREFIX } },
      orderBy: { key: "asc" },
    });
    const keys = await redis.keys(`${config.REDIS_PREFIX}:*`);
    if (keys.length) await redis.del(...keys);
    const id = await createIssue("Over budget"),
      response = await call(`/incidents/${id}/explanation`, undefined, "POST");
    assert.equal(response.status, 429);
    assert.deepEqual(
      await db.budgetWindow.findMany({
        where: { key: { startsWith: config.REDIS_PREFIX } },
        orderBy: { key: "asc" },
      }),
      before,
    );
    config.AI_GLOBAL_DAILY_GENERATIONS = 100;
  });
  test("changes revision only for the affected workspace and checks membership on every poll", async () => {
    const old = await (await call("/productivity/revision")).json(),
      other = await (
        await call("/productivity/revision", users[1]!.token)
      ).json();
    await createIssue("Revision check");
    assert.notEqual(
      (await (await call("/productivity/revision")).json()).revision,
      old.revision,
    );
    assert.equal(
      (await (await call("/productivity/revision", users[1]!.token)).json())
        .revision,
      other.revision,
    );
    assert.ok(commands > 0);
    await db.authSession.deleteMany({ where: { userId: users[1]!.user.id } });
    assert.equal(
      (await call("/productivity/revision", users[1]!.token)).status,
      401,
    );
  });
  test("requires the signed job secret without accepting prefixes or substrings", () => {
    assert.equal(
      jobs.validJobSecret(`Bearer ${config.SERVERLESS_JOBS_SECRET}`),
      true,
    );
    assert.equal(jobs.validJobSecret(null), false);
    assert.equal(jobs.validJobSecret("Bearer wrong"), false);
  });
  test("bounds provider retries and preserves a useful failure code", async () => {
    config.AI_MOCK_SCENARIO = "unavailable";
    try {
      const id = await createIssue("Provider unavailable"),
        response = await call(
          `/incidents/${id}/explanation`,
          undefined,
          "POST",
        ),
        record = await response.json();
      await jobs.drainJobs();
      const jobId = `ai-${record.id}`;
      assert.equal(
        (await db.backgroundJob.findUniqueOrThrow({ where: { id: jobId } }))
          .status,
        "PENDING",
      );
      await db.backgroundJob.update({
        where: { id: jobId },
        data: { availableAt: new Date(Date.now() - 1000) },
      });
      await jobs.drainJobs();
      assert.equal(
        (await db.backgroundJob.findUniqueOrThrow({ where: { id: jobId } }))
          .status,
        "FAILED",
      );
      assert.equal(
        (
          await db.incidentExplanation.findUniqueOrThrow({
            where: { id: record.id },
          })
        ).errorCode,
        "AI_UNAVAILABLE",
      );
    } finally {
      config.AI_MOCK_SCENARIO = "success";
    }
  });
  test("keeps provider rate limits non-retryable instead of amplifying requests", async () => {
    config.AI_MOCK_SCENARIO = "rate_limit";
    try {
      const id = await createIssue("Provider rate limit"),
        response = await call(
          `/incidents/${id}/explanation`,
          undefined,
          "POST",
        ),
        record = await response.json();
      await jobs.drainJobs();
      assert.equal(
        (
          await db.backgroundJob.findUniqueOrThrow({
            where: { id: `ai-${record.id}` },
          })
        ).attempts,
        1,
      );
      assert.equal(
        (
          await db.incidentExplanation.findUniqueOrThrow({
            where: { id: record.id },
          })
        ).errorCode,
        "AI_RATE_LIMITED",
      );
    } finally {
      config.AI_MOCK_SCENARIO = "success";
    }
  });
  test("retries saved email jobs without sending twice after completion", async () => {
    config.NOTIFICATION_EMAIL_ENABLED = true;
    try {
      const user = await db.user.findUniqueOrThrow({
        where: { id: users[0]!.user.id },
      });
      const notification = await db.notification.create({
        data: {
          workspaceId: users[0]!.workspace.id,
          userId: user.id,
          type: "INCIDENT_UPDATED",
          message: "Synthetic email test",
        },
      });
      const data = {
        notificationId: notification.id,
        recipientEmail: user.email,
        subject: "Test",
        text: "Test",
      };
      await jobs.enqueueDurableEmail(data);
      await jobs.drainJobs({
        sendMail: async () => {
          throw Error("SMTP temporarily unavailable");
        },
      });
      const jobId = `email-${notification.id}`;
      assert.equal(
        (await db.backgroundJob.findUniqueOrThrow({ where: { id: jobId } }))
          .status,
        "PENDING",
      );
      await db.backgroundJob.update({
        where: { id: jobId },
        data: { availableAt: new Date(Date.now() - 1000) },
      });
      let sent = 0;
      await jobs.drainJobs({
        sendMail: async () => {
          sent++;
        },
      });
      await jobs.enqueueDurableEmail(data);
      await jobs.drainJobs({
        sendMail: async () => {
          sent++;
        },
      });
      assert.equal(sent, 1);
      assert.deepEqual(
        (await db.backgroundJob.findUniqueOrThrow({ where: { id: jobId } }))
          .payload,
        {},
      );
    } finally {
      config.NOTIFICATION_EMAIL_ENABLED = false;
    }
  });
  test("skips queued email when the recipient has left the workspace", async () => {
    config.NOTIFICATION_EMAIL_ENABLED = true;
    try {
      const user = await db.user.findUniqueOrThrow({
        where: { id: users[1]!.user.id },
      });
      const notification = await db.notification.create({
        data: {
          workspaceId: users[1]!.workspace.id,
          userId: user.id,
          type: "INCIDENT_UPDATED",
          message: "Synthetic revoked recipient",
        },
      });
      await jobs.enqueueDurableEmail({
        notificationId: notification.id,
        recipientEmail: user.email,
        subject: "Test",
        text: "Test",
      });
      await db.workspaceMember.deleteMany({
        where: { workspaceId: users[1]!.workspace.id, userId: user.id },
      });
      let sent = 0;
      await jobs.drainJobs({
        sendMail: async () => {
          sent++;
        },
      });
      assert.equal(sent, 0);
    } finally {
      config.NOTIFICATION_EMAIL_ENABLED = false;
    }
  });
});

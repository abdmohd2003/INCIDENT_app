import { createHmac } from "node:crypto";
import { Worker } from "bullmq";
import type { ExplanationJob } from "../src/ai/explanation.types.js";
import { beforeAll, afterAll, describe, test, expect } from "bun:test";
import { createServer, type Server } from "node:http";
const suite =
  process.env.RUN_INTEGRATION_TESTS === "true" ? describe : describe.skip;
suite("phased productivity with real database and role isolation", () => {
  let worker: Worker<ExplanationJob>;
  let closeQueue: () => Promise<void>;
  let prefix: string;
  let server: Server;
  let base: string;
  let db: typeof import("../src/lib/prisma.js").prisma;
  let redis: typeof import("../src/lib/redis.js").rateLimitRedis;
  let sockets: typeof import("../src/realtime/socket.js");
  let accounts: {
    token: string;
    user: { id: string };
    workspace: { id: string };
  }[] = [];
  const request = (
    path: string,
    token: string,
    method = "GET",
    data?: unknown,
  ) =>
    fetch(`${base}/api/v1${path}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
        "X-Proxy-Secret": "productivity-integration-proxy-secret-32",
      },
      ...(data ? { body: JSON.stringify(data) } : {}),
    });
  beforeAll(async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (
      process.env.NODE_ENV !== "test" ||
      !url.pathname.endsWith("_test") ||
      !["127.0.0.1", "localhost"].includes(url.hostname) ||
      !process.env.REDIS_PREFIX?.startsWith("incident_test")
    )
      throw new Error("Use isolated local test services.");
    Object.assign(process.env, {
      DEMO_MODE: "false",
      REGISTRATION_ENABLED: "true",
      API_PROXY_SECRET: "productivity-integration-proxy-secret-32",
      REDIS_PREFIX: `${process.env.REDIS_PREFIX}_productivity_${crypto.randomUUID()}`,
      RATE_LIMIT_POINTS: "10000",
      LOGIN_RATE_LIMIT_POINTS: "1000",
      NOTIFICATION_EMAIL_ENABLED: "false",
      AI_ENABLED: "true",
      AI_PROVIDER: "mock",
      AI_MOCK_SCENARIO: "success",
      AI_MOCK_DELAY_MS: "0",
      AI_RATE_LIMIT_POINTS: "60",
      AI_DAILY_GENERATIONS: "100",
      AI_GLOBAL_DAILY_GENERATIONS: "100",
    });
    const [database, redisModule, socketModule, { default: app }] =
      await Promise.all([
        import("../src/lib/prisma.js"),
        import("../src/lib/redis.js"),
        import("../src/realtime/socket.js"),
        import("../src/app.js"),
      ]);
    db = database.prisma;
    redis = redisModule.rateLimitRedis;
    sockets = socketModule;
    server = createServer(app);
    sockets.initializeSocket(server);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing listener");
    base = `http://127.0.0.1:${address.port}`;
    if (redis.status !== "ready")
      await new Promise<void>((resolve) => redis.once("ready", resolve));
    prefix = process.env.REDIS_PREFIX!;
    const [{ processExplanation }, queue] = await Promise.all([
      import("../src/workers/explanation.processor.js"),
      import("../src/queues/explanation.queue.js"),
    ]);
    closeQueue = async () => {
      await queue.getExplanationQueue().obliterate({ force: true });
      await queue.closeExplanationQueue();
    };
    worker = new Worker<ExplanationJob>(
      "incident-explanations",
      processExplanation,
      {
        connection: { url: process.env.REDIS_URL!, maxRetriesPerRequest: null },
        prefix,
        concurrency: 1,
      },
    );
    await worker.waitUntilReady();
    await redis.set(`${prefix}:health:ai-worker`, "1", "EX", 120);
    for (let i = 0; i < 3; i++) {
      const r = await request("/auth/register", "", "POST", {
        name: `Productivity ${i}`,
        email: `productivity-${crypto.randomUUID()}@example.invalid`,
        password: "test-password-only-12345",
      });
      expect(r.status).toBe(201);
      accounts.push(await r.json());
    }
    await db.workspaceMember.createMany({
      data: [
        {
          workspaceId: accounts[0]!.workspace.id,
          userId: accounts[1]!.user.id,
          role: "RESPONDER",
        },
        {
          workspaceId: accounts[0]!.workspace.id,
          userId: accounts[2]!.user.id,
          role: "VIEWER",
        },
      ],
    });
    const sessions = await import("../src/services/session.service.js");
    accounts[1]!.token = (
      await sessions.createSession(
        accounts[1]!.user.id,
        false,
        accounts[0]!.workspace.id,
      )
    ).token;
    accounts[2]!.token = (
      await sessions.createSession(
        accounts[2]!.user.id,
        false,
        accounts[0]!.workspace.id,
      )
    ).token;
  }, 20_000);
  afterAll(async () => {
    server?.closeAllConnections();
    await worker?.close();
    if (closeQueue) await closeQueue();
    if (sockets) await sockets.closeSocket();
    if (db) {
      await db.workspace.deleteMany({
        where: { id: { in: accounts.map((a) => a.workspace.id) } },
      });
      await db.user.deleteMany({
        where: { id: { in: accounts.map((a) => a.user.id) } },
      });
      await db.$disconnect();
    }
    if (redis) {
      const keys = await redis.keys(`${prefix}:*`);
      if (keys.length) await redis.del(...keys);
      await redis.quit();
    }
  });
  test("insight aggregates preserve first acknowledgement, active scope and workspace isolation", async () => {
    const now = Date.now(),
      created = new Date(now - 8 * 86_400_000);
    const first = accounts[0]!,
      other = accounts[1]!;
    const rows = [];
    try {
      for (const data of [
        {
          workspaceId: first.workspace.id,
          assignedToId: first.user.id,
          blockedReason: "Waiting",
          dueAt: new Date(now - 60_000),
          status: "OPEN" as const,
        },
        {
          workspaceId: first.workspace.id,
          dueAt: new Date(now + 86_400_000),
          status: "INVESTIGATING" as const,
        },
        {
          workspaceId: first.workspace.id,
          blockedReason: "Closed",
          dueAt: new Date(now - 60_000),
          status: "RESOLVED" as const,
        },
        {
          workspaceId: other.workspace.id,
          blockedReason: "Other team",
          dueAt: new Date(now - 60_000),
          status: "OPEN" as const,
        },
      ])
        rows.push(
          await db.incident.create({
            data: {
              ...data,
              title: "Aggregate regression",
              createdById: first.user.id,
              createdAt: created,
            },
          }),
        );
      await db.incidentEvent.createMany({
        data: [
          {
            incidentId: rows[0]!.id,
            type: "STATUS_CHANGED",
            message: "First response",
            createdAt: new Date(created.getTime() + 10 * 60_000),
          },
          {
            incidentId: rows[0]!.id,
            type: "STATUS_CHANGED",
            message: "Later response",
            createdAt: new Date(created.getTime() + 50 * 60_000),
          },
          {
            incidentId: rows[2]!.id,
            type: "STATUS_CHANGED",
            message: "Resolved response",
            createdAt: new Date(created.getTime() + 30 * 60_000),
          },
          {
            incidentId: rows[0]!.id,
            type: "STATUS_CHANGED",
            message: "Issue reopened: checking",
            createdAt: new Date(created.getTime() + 60 * 60_000),
          },
          {
            incidentId: rows[3]!.id,
            type: "STATUS_CHANGED",
            message: "Issue reopened: private",
            createdAt: new Date(created.getTime() + 100 * 60_000),
          },
        ],
      });
      for (const token of [first.token, accounts[2]!.token]) {
        const response = await request("/productivity/insights", token);
        expect(response.status).toBe(200);
        const result = await response.json();
        expect(result).toMatchObject({
          overdue: 1,
          blocked: 1,
          unassigned: 1,
          olderThanSevenDays: 2,
          acknowledgementMinutes: 20,
          reopenEvents: 1,
        });
        expect(
          result.workload
            .map((w: { count: number }) => w.count)
            .reduce((a: number, b: number) => a + b, 0),
        ).toBe(2);
        expect(result.oldest.map((r: { id: string }) => r.id).sort()).toEqual(
          rows
            .slice(0, 2)
            .map((r) => r.id)
            .sort(),
        );
      }
      const { createSession } =
        await import("../src/services/session.service.js");
      const privateSession = await createSession(
        other.user.id,
        false,
        other.workspace.id,
      );
      const isolated = await (
        await request("/productivity/insights", privateSession.token)
      ).json();
      expect(isolated).toMatchObject({
        overdue: 1,
        blocked: 1,
        unassigned: 1,
        acknowledgementMinutes: 100,
        reopenEvents: 1,
      });
    } finally {
      await db.incident.deleteMany({
        where: { id: { in: rows.map((r) => r.id) } },
      });
    }
    const empty = await (
      await request("/productivity/insights", first.token)
    ).json();
    expect(empty).toMatchObject({
      overdue: 0,
      blocked: 0,
      unassigned: 0,
      olderThanSevenDays: 0,
      acknowledgementMinutes: null,
      reopenEvents: 0,
      workload: [],
      oldest: [],
    });
  });
  test("allocates unique references under concurrent creation and respects queue scope", async () => {
    const results = await Promise.all(
      Array.from({ length: 6 }, (_, n) =>
        request("/incidents", accounts[0]!.token, "POST", {
          title: `Phase one ${n}`,
        }).then((r) => r.json()),
      ),
    );
    expect(new Set(results.map((r) => r.number)).size).toBe(6);
    expect(
      (
        await request(
          "/incidents?search=TRC-99999999999999999999999999",
          accounts[0]!.token,
        )
      ).status,
    ).toBe(200);
    const foreign = await request(
      "/incidents",
      (
        await (
          await import("../src/services/session.service.js")
        ).createSession(accounts[1]!.user.id, false, accounts[1]!.workspace.id)
      ).token,
      "POST",
      { title: "Foreign queue" },
    );
    expect(foreign.status).toBe(201);
    expect(
      (
        await (
          await request("/incidents?queue=unassigned", accounts[0]!.token)
        ).json()
      ).pagination.total,
    ).toBe(6);
    expect(
      (
        await (
          await request("/incidents?queue=mine", accounts[1]!.token)
        ).json()
      ).pagination.total,
    ).toBe(0);
    expect(
      (
        await request("/incidents", accounts[2]!.token, "POST", {
          title: "Denied",
        })
      ).status,
    ).toBe(403);
  });
  test("keeps private views private and reserves team publishing and templates for admins", async () => {
    const admin = accounts[0]!.token,
      responder = accounts[1]!.token,
      viewer = accounts[2]!.token;
    const saved = await request("/productivity/views", responder, "POST", {
      name: "Only mine",
      filters: { queue: "mine" },
    });
    expect(saved.status).toBe(201);
    expect(
      (await (await request("/productivity/views", admin)).json()).views,
    ).toHaveLength(0);
    expect(
      (
        await request("/productivity/views", responder, "POST", {
          name: "Denied",
          shared: true,
          filters: {},
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request("/productivity/views", admin, "POST", {
          name: "Team queue",
          shared: true,
          filters: { queue: "unassigned" },
        })
      ).status,
    ).toBe(201);
    expect(
      (await (await request("/productivity/views", viewer)).json()).views,
    ).toHaveLength(1);
    expect(
      (
        await request("/productivity/templates", viewer, "POST", {
          name: "Denied",
          description: "x",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request("/productivity/templates", admin, "POST", {
          name: "Release",
          description: "What changed?",
        })
      ).status,
    ).toBe(201);
    expect(
      (await (await request("/productivity/templates", responder)).json())
        .templates,
    ).toHaveLength(5);
  });
  test("planning, owned tasks, blockers, and resolution reports preserve permissions", async () => {
    const admin = accounts[0]!.token,
      responder = accounts[1]!.token,
      viewer = accounts[2]!.token;
    const issue = await (
      await request("/incidents", admin, "POST", {
        title: "Task completion guard",
      })
    ).json();
    const path = `/incidents/${issue.id}/work`;
    expect(
      (
        await request(`${path}/details`, viewer, "PATCH", {
          blockedReason: "denied",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(`${path}/details`, responder, "PATCH", {
          blockedReason: "Waiting for logs",
          service: "Payments",
          labels: ["billing", "billing"],
          dueAt: new Date(Date.now() - 60_000).toISOString(),
        })
      ).status,
    ).toBe(200);
    const task = await (
      await request(`${path}/tasks`, responder, "POST", {
        title: "Check logs",
        assignedToId: accounts[1]!.user.id,
      })
    ).json();
    expect(
      (
        await request(`${path}/tasks`, admin, "POST", {
          title: "Invalid viewer owner",
          assignedToId: accounts[2]!.user.id,
        })
      ).status,
    ).toBe(409);
    for (const status of ["INVESTIGATING", "MITIGATING", "RESOLVING"])
      expect(
        (
          await request(`/incidents/${issue.id}/status`, admin, "PATCH", {
            status,
          })
        ).status,
      ).toBe(200);
    expect(
      (
        await request(`/incidents/${issue.id}/status`, admin, "PATCH", {
          status: "RESOLVED",
        })
      ).status,
    ).toBe(409);
    expect(
      (
        await request(`${path}/tasks/${task.id}`, responder, "PATCH", {
          done: true,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(`${path}/details`, responder, "PATCH", {
          resolution: {
            summary: "Errors investigated",
            cause: "Not confirmed",
            fix: "Rolled back release",
            verification: "Fictional successful checkout test",
            followUp: "Add regression test",
          },
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(`/incidents/${issue.id}/status`, admin, "PATCH", {
          status: "RESOLVED",
        })
      ).status,
    ).toBe(200);
    expect(
      (await (await request(`/incidents/${issue.id}`, viewer)).json()).labels,
    ).toEqual(["billing"]);
  });
  test("relations, tasks, files, exports, and shared settings cannot cross workspace boundaries", async () => {
    const admin = accounts[0]!.token;
    const foreignToken = (
      await (
        await import("../src/services/session.service.js")
      ).createSession(accounts[1]!.user.id, false, accounts[1]!.workspace.id)
    ).token;
    const foreign = await (
      await request("/incidents", foreignToken, "POST", {
        title: "Foreign private work",
      })
    ).json();
    const own = await (
      await request("/incidents", admin, "POST", { title: "Own private work" })
    ).json();
    const foreignTask = await (
      await request(
        `/incidents/${foreign.id}/work/tasks`,
        foreignToken,
        "POST",
        { title: "Foreign task" },
      )
    ).json();
    expect(
      (
        await request(`/incidents/${own.id}/work/links`, admin, "POST", {
          targetId: foreign.id,
          kind: "related",
        })
      ).status,
    ).toBe(404);
    expect((await request(`/incidents/${foreign.id}/work`, admin)).status).toBe(
      404,
    );
    expect(
      (
        await request(
          `/incidents/${own.id}/work/tasks/${foreignTask.id}`,
          admin,
          "PATCH",
          { done: true },
        )
      ).status,
    ).toBe(404);
    const file = await (
      await request(
        `/incidents/${foreign.id}/work/attachments`,
        foreignToken,
        "POST",
        {
          name: "evidence.txt",
          contentType: "text/plain",
          base64: Buffer.from("private foreign bytes").toString("base64"),
        },
      )
    ).json();
    expect(
      (await request(`/incidents/${own.id}/work/attachments/${file.id}`, admin))
        .status,
    ).toBe(404);
    const exported = await (
      await request("/productivity/export", admin)
    ).json();
    expect(
      exported.issues.some((i: { id: string }) => i.id === foreign.id),
    ).toBe(false);
    expect(
      (
        await request("/productivity/import", accounts[1]!.token, "POST", {
          issues: [{ title: "Denied import" }],
        })
      ).status,
    ).toBe(403);
  });
  test("watchers, mentions, preferences and reminders are scoped and deduplicated", async () => {
    const admin = accounts[0]!.token,
      responder = accounts[1]!.token;
    const issue = await (
      await request("/incidents", admin, "POST", {
        title: "Notification tests",
      })
    ).json();
    await request(`/incidents/${issue.id}/work/watch`, responder, "PUT", {
      watching: true,
    });
    await request(`/incidents/${issue.id}/comments`, admin, "POST", {
      content: "A new development",
    });
    expect(
      await db.notification.count({
        where: { incidentId: issue.id, userId: accounts[1]!.user.id },
      }),
    ).toBe(1);
    await request("/auth/account", responder, "PATCH", {
      notifyComments: false,
    });
    await request(`/incidents/${issue.id}/comments`, admin, "POST", {
      content: "Muted development",
    });
    expect(
      await db.notification.count({
        where: { incidentId: issue.id, userId: accounts[1]!.user.id },
      }),
    ).toBe(1);
    await request("/auth/account", responder, "PATCH", {
      notifyComments: true,
    });
    await request(`/incidents/${issue.id}/work/watch`, responder, "PUT", {
      watching: false,
    });
    const mentioned = await db.user.findUniqueOrThrow({
      where: { id: accounts[1]!.user.id },
    });
    await request(`/incidents/${issue.id}/comments`, admin, "POST", {
      content: `Please review @${mentioned.email}`,
    });
    expect(
      await db.notification.count({
        where: { incidentId: issue.id, userId: accounts[1]!.user.id },
      }),
    ).toBe(2);
    await request(`/incidents/${issue.id}/work/details`, admin, "PATCH", {
      dueAt: new Date(Date.now() - 60_000).toISOString(),
    });
    const { sendDueReminders } =
      await import("../src/services/issue-work.service.js");
    await Promise.all([sendDueReminders(), sendDueReminders()]);
    expect(
      await db.notification.count({
        where: {
          incidentId: issue.id,
          message: "An open issue has passed its due date.",
        },
      }),
    ).toBe(1);
  });
  test("rules assign only eligible members and files enforce storage boundaries", async () => {
    const admin = accounts[0]!.token;
    expect(
      (
        await request("/productivity/rules", accounts[1]!.token, "POST", {
          name: "Denied",
          label: "x",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request("/productivity/rules", admin, "POST", {
          name: "Payments to responder",
          service: "Payments",
          assigneeId: accounts[1]!.user.id,
          label: "payments",
        })
      ).status,
    ).toBe(201);
    const issue = await (
      await request("/incidents", admin, "POST", {
        title: "Automation example",
        service: "Payments",
      })
    ).json();
    expect(issue.assignedToId).toBe(accounts[1]!.user.id);
    expect(issue.labels).toContain("payments");
    const path = `/incidents/${issue.id}/work/attachments`;
    expect(
      (
        await request(path, accounts[2]!.token, "POST", {
          name: "denied.txt",
          contentType: "text/plain",
          base64: "dGVzdA==",
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(path, admin, "POST", {
          name: "../unsafe.txt",
          contentType: "text/plain",
          base64: "dGVzdA==",
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await request(path, admin, "POST", {
          name: "unsafe.svg",
          contentType: "image/svg+xml",
          base64: "dGVzdA==",
        })
      ).status,
    ).toBe(400);
    const file = await (
      await request(path, admin, "POST", {
        name: "note.txt",
        contentType: "text/plain",
        base64: Buffer.from("Fictional evidence").toString("base64"),
      })
    ).json();
    expect(
      (await (await request(`${path}/${file.id}`, accounts[2]!.token)).json())
        .base64,
    ).toBe(Buffer.from("Fictional evidence").toString("base64"));
  });
  test("signed GitHub intake rejects tampering and deduplicates concurrent deliveries", async () => {
    const integrationResponse = await request(
      "/productivity/integrations",
      accounts[0]!.token,
      "POST",
      { name: "Test repository" },
    );
    expect(integrationResponse.status).toBe(201);
    const integration = await integrationResponse.json();
    const listed = await (
      await request("/productivity/integrations", accounts[0]!.token)
    ).json();
    expect(JSON.stringify(listed)).not.toContain(integration.secret);
    expect(
      (await request("/productivity/integrations", accounts[1]!.token)).status,
    ).toBe(403);
    const payload = JSON.stringify({
      action: "opened",
      issue: { title: "GitHub example", body: "Fictional webhook body" },
      repository: { full_name: "example/test" },
    });
    const signature = `sha256=${createHmac("sha256", integration.secret).update(payload).digest("hex")}`;
    const send = (body: string, sig = signature) =>
      fetch(`${base}/integrations/github/${integration.id}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-hub-signature-256": sig,
          "x-github-event": "issues",
          "x-github-delivery": "test-delivery-1",
        },
        body,
      });
    expect(
      (await send(payload.replace("GitHub example", "Tampered"))).status,
    ).toBe(401);
    const replies = await Promise.all([send(payload), send(payload)]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(
      await db.incident.count({
        where: {
          workspaceId: accounts[0]!.workspace.id,
          title: "GitHub example",
        },
      }),
    ).toBe(1);
  });
  test("AI drafts use the existing queue, redact credentials, stay private and reuse cached results", async () => {
    const notes =
      "Checkout returns errors after a release. API key sk-proj-abcdefghijklmnopqrstuvwxyz123456789. Cause is not confirmed.";
    const created = await request(
      "/productivity/ai-drafts",
      accounts[0]!.token,
      "POST",
      { notes },
    );
    expect(created.status).toBe(202);
    const record = await created.json();
    let result: { status: string; result?: unknown } = { status: "" };
    for (let n = 0; n < 100; n++) {
      result = await (
        await request(
          `/productivity/ai-drafts/${record.id}`,
          accounts[0]!.token,
        )
      ).json();
      if (result.status === "READY") break;
      await Bun.sleep(40);
    }
    expect(result.status).toBe("READY");
    expect(JSON.stringify(result.result)).not.toContain(
      "sk-proj-abcdefghijklmnopqrstuvwxyz123456789",
    );
    expect(
      (
        await request(
          `/productivity/ai-drafts/${record.id}`,
          accounts[1]!.token,
        )
      ).status,
    ).toBe(404);
    expect(
      (
        await request("/productivity/ai-drafts", accounts[2]!.token, "POST", {
          notes,
        })
      ).status,
    ).toBe(403);
    const cached = await (
      await request("/productivity/ai-drafts", accounts[0]!.token, "POST", {
        notes,
      })
    ).json();
    expect(cached.cached).toBe(true);
    expect(cached.id).toBe(record.id);
    expect(await redis.get(`${prefix}:ai-global-daily:all-workspaces`)).toBe(
      "1",
    );
  });
  test("recovery tokens are hashed, single-use, and revoke the affected user's sessions", async () => {
    const { requestAccountToken, consumeAccountToken } =
      await import("../src/services/account.service.js");
    const target = await db.user.findUniqueOrThrow({
      where: { id: accounts[2]!.user.id },
    });
    const messages: string[] = [];
    const deliver = async ({ text }: { text: string }) => {
      messages.push(text);
      return { skipped: false, messageId: "test-only" };
    };
    await requestAccountToken(target.email, "verify", deliver);
    const verify = /#verify:([A-Za-z0-9_-]{43})/.exec(messages[0]!)![1]!;
    expect(
      JSON.stringify(
        await db.accountToken.findMany({ where: { userId: target.id } }),
      ),
    ).not.toContain(verify);
    await consumeAccountToken(verify, "verify");
    expect(
      (await db.user.findUniqueOrThrow({ where: { id: target.id } }))
        .emailVerifiedAt,
    ).not.toBeNull();
    await expect(consumeAccountToken(verify, "verify")).rejects.toMatchObject({
      code: "INVALID_LINK",
    });
    await requestAccountToken(target.email, "reset", deliver);
    const token = /#reset:([A-Za-z0-9_-]{43})/.exec(messages[1]!)![1]!;
    await consumeAccountToken(token, "reset", "changed-test-password-12345");
    expect(await db.authSession.count({ where: { userId: target.id } })).toBe(
      0,
    );
    await expect(
      consumeAccountToken(token, "reset", "changed-test-password-12345"),
    ).rejects.toMatchObject({ code: "INVALID_LINK" });
  });
});

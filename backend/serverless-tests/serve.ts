// Local test harness only. Never included by the Netlify functions or production build.
import { createServer } from "node:http";
import Redis from "ioredis";
const database = new URL(process.env.DATABASE_URL ?? "");
if (
  process.env.NODE_ENV !== "test" ||
  process.env.RUN_SERVERLESS_TESTS !== "true" ||
  !database.pathname.endsWith("_test") ||
  !["localhost", "127.0.0.1"].includes(database.hostname)
)
  throw Error("Use an isolated local test database");
Object.assign(process.env, {
  HOSTING_MODE: "serverless",
  DEMO_MODE: "false",
  REGISTRATION_ENABLED: "true",
  AI_ENABLED: "true",
  AI_PROVIDER: "mock",
  AI_MOCK_DELAY_MS: "0",
  AI_MOCK_SCENARIO: "success",
  AI_RATE_LIMIT_POINTS: "60",
  AI_DAILY_GENERATIONS: "100",
  AI_GLOBAL_DAILY_GENERATIONS: "100",
  NOTIFICATION_EMAIL_ENABLED: "false",
  TRUST_PROXY: "1",
  APP_ORIGIN: "http://localhost:13001",
  CORS_ORIGINS: "http://localhost:13001",
  UPSTASH_REDIS_REST_URL: "http://upstash.test",
  UPSTASH_REDIS_REST_TOKEN: "test-rest-token",
  SERVERLESS_JOBS_SECRET: "test-only-job-secret-at-least-32-characters",
  RATE_LIMIT_POINTS: "10000",
  LOGIN_RATE_LIMIT_POINTS: "1000",
});
const redis = new Redis(process.env.REDIS_URL!);
let jobs: typeof import("../src/serverless/jobs.js");
globalThis.fetch = (async (input, init) => {
  const url = String(input);
  if (url === "http://upstash.test") {
    const [command, ...args] = JSON.parse(String(init?.body));
    return Response.json({ result: await redis.call(command, ...args) });
  }
  if (
    url.startsWith("http://localhost:13001/.netlify/functions/process-jobs")
  ) {
    setTimeout(
      () =>
        void jobs
          .drainJobs()
          .catch(() => console.error("Local background test failed")),
      10,
    );
    return new Response(null, { status: 202 });
  }
  throw Error("External requests are disabled by the test harness");
}) as typeof fetch;
jobs = await import("../src/serverless/jobs.js");
const { api } = await import("../src/serverless/http.js");
const { prisma } = await import("../src/lib/prisma.js");
const server = createServer(async (req, res) => {
  try {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers))
      if (v) headers.set(k, Array.isArray(v) ? v.join(",") : v);
    const response = await api(
      new Request(`http://localhost:13000${req.url}`, {
        method: req.method,
        headers,
        ...(!["GET", "HEAD"].includes(req.method ?? "GET")
          ? { body: Buffer.concat(chunks) }
          : {}),
      }),
      "127.0.0.1",
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch {
    res.writeHead(500);
    res.end("Local test harness failed");
  }
});
server.listen(13000, "127.0.0.1", () =>
  console.info(
    "Isolated serverless test API listening on 13000; AI and Upstash are simulated",
  ),
);
const stop = () => {
  server.closeAllConnections();
  server.close();
  void Promise.all([prisma.$disconnect(), redis.quit()]).then(() =>
    process.exit(0),
  );
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);

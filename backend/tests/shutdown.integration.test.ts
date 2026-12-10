import { expect, test } from "bun:test";
import { createServer } from "node:http";
import { connect, type Socket } from "node:net";

const integration = process.env.RUN_INTEGRATION_TESTS === "true" ? test : test.skip;

integration("SIGTERM exits cleanly with an idle HTTP keepalive connection", async () => {
  const database = new URL(process.env.DATABASE_URL ?? "");
  if (process.env.NODE_ENV !== "test" || !database.pathname.endsWith("_test") || !["localhost", "127.0.0.1"].includes(database.hostname)) {
    throw new Error("A dedicated local *_test database is required");
  }
  const reservation = createServer();
  await new Promise<void>((resolve) => reservation.listen(0, "127.0.0.1", resolve));
  const address = reservation.address();
  if (!address || typeof address === "string") throw new Error("Could not reserve a test port");
  await new Promise<void>((resolve) => reservation.close(() => resolve()));
  const child = Bun.spawn([process.execPath, "src/server.ts"], {
    cwd: `${import.meta.dir}/..`,
    env: { ...process.env, PORT: String(address.port), DEMO_MODE: "true", SENTRY_DSN: "", NOTIFICATION_EMAIL_ENABLED: "false", LOG_LEVEL: "info" },
    stdout: "pipe", stderr: "pipe",
  });
  let socket: Socket | undefined;
  try {
    const deadline = Date.now() + 5000;
    while (true) {
      try {
        const response = await fetch(`http://127.0.0.1:${address.port}/health/live`);
        if (response.ok) break;
      } catch { /* Wait for the child listener. */ }
      if (Date.now() > deadline) throw new Error("Child API did not start");
      await Bun.sleep(25);
    }
    socket = connect({ host: "127.0.0.1", port: address.port });
    await new Promise<void>((resolve, reject) => {
      socket!.once("error", reject);
      socket!.once("connect", () => socket!.write("GET /health/live HTTP/1.1\r\nHost: localhost\r\nConnection: keep-alive\r\n\r\n"));
      socket!.once("data", () => resolve());
    });
    child.kill("SIGTERM");
    const timeout = setTimeout(() => child.kill("SIGKILL"), 4000);
    const code = await child.exited;
    clearTimeout(timeout);
    const logs = await new Response(child.stdout).text();
    const errors = await new Response(child.stderr).text();
    if (code !== 0) throw new Error(`API exited with ${code}\n${logs}\n${errors}`);
    expect(code).toBe(0);
    expect(logs).toContain("API shutdown complete");
    expect(logs).not.toContain("shutdown exceeded");
  } finally {
    socket?.destroy();
    if (child.exitCode === null) child.kill("SIGKILL");
  }
}, 12_000);

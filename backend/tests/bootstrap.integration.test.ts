import { describe, expect, test } from "bun:test";
import { Client } from "pg";
import { fileURLToPath } from "node:url";

const suite = process.env.RUN_INTEGRATION_TESTS === "true" ? describe : describe.skip;
suite("first admin bootstrap", () => {
  test("creates an admin on an empty migrated database and refuses to overwrite it", async () => {
    const url = new URL(process.env.DATABASE_URL ?? "");
    if (process.env.NODE_ENV !== "test" || !url.pathname.endsWith("_test") || !["localhost", "127.0.0.1"].includes(url.hostname)) throw new Error("Bootstrap test requires a disposable local *_test database.");
    const name = `tracelorn_bootstrap_${crypto.randomUUID().replaceAll("-", "")}_test`;
    const admin = new Client({ connectionString: url.href }); await admin.connect();
    let created = false;
    let connection: Client | undefined;
    try {
      await admin.query(`CREATE DATABASE "${name}"`); created = true;
      url.pathname = `/${name}`;
      const cwd = fileURLToPath(new URL("../", import.meta.url));
      const childEnv = { ...process.env, DATABASE_URL: url.href, DEMO_MODE: "false", BOOTSTRAP_ADMIN_NAME: "Bootstrap test", BOOTSTRAP_ADMIN_EMAIL: "bootstrap@example.invalid", BOOTSTRAP_ADMIN_PASSWORD: "synthetic-bootstrap-password-12345", BOOTSTRAP_WORKSPACE_NAME: "Private bootstrap workspace" };
      const migration = Bun.spawnSync([process.execPath, "node_modules/prisma/build/index.js", "migrate", "deploy"], { cwd, env: childEnv });
      expect(migration.exitCode).toBe(0);
      const command = [process.execPath, "src/scripts/bootstrap.ts"];
      const first = Bun.spawnSync(command, { cwd, env: childEnv }); expect(first.exitCode).toBe(0);
      expect(first.stdout.toString()).not.toContain(childEnv.BOOTSTRAP_ADMIN_PASSWORD);
      const second = Bun.spawnSync(command, { cwd, env: childEnv }); expect(second.exitCode).toBe(1);
      expect(second.stderr.toString()).toContain("Existing accounts and roles were not changed");
      connection = new Client({ connectionString: url.href }); await connection.connect();
      expect((await connection.query('SELECT count(*)::int AS count FROM "User"')).rows[0].count).toBe(1);
      expect((await connection.query('SELECT role FROM "WorkspaceMember"')).rows).toEqual([{ role: "ADMIN" }]);
      const user = (await connection.query('SELECT "passwordHash" FROM "User"')).rows[0];
      expect(user.passwordHash).not.toBe(childEnv.BOOTSTRAP_ADMIN_PASSWORD);
      expect(user.passwordHash).toStartWith("$2");
    } finally {
      await connection?.end();
      if (created) await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      await admin.end();
    }
  }, 30_000);
});

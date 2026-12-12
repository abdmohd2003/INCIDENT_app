import { randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { createIssueInTransaction } from "../services/incident.service.js";
import { env } from "../config/env.js";
import { closeRateLimitRedis } from "../lib/redis.js";
import { prisma } from "../lib/prisma.js";

// Intentionally absent from app startup and deployment preparation.
const workspaceId = "clocaltestworkspace000000000";
try {
  const origin = new URL(
    process.env.TEST_APP_ORIGIN ?? "https://not-local.invalid",
  );
  if (
    process.env.LOCAL_TEST_USERS !== "true" ||
    env.DEMO_MODE ||
    env.corsOrigins.some(
      (value) => !["localhost", "127.0.0.1"].includes(new URL(value).hostname),
    ) ||
    !["localhost", "127.0.0.1"].includes(origin.hostname)
  )
    throw new Error(
      "Explicit local opt-in is required: LOCAL_TEST_USERS=true TEST_APP_ORIGIN=http://localhost:3001, DEMO_MODE=false.",
    );
  const existing = await prisma.workspace.findUnique({
    where: { id: workspaceId },
  });
  if (existing)
    throw new Error(
      "The Local role testing workspace already exists. Existing accounts and passwords were preserved.",
    );
  const accounts = await Promise.all(
    (["ADMIN", "RESPONDER", "VIEWER"] as const).map(async (role) => {
      const password = `Test-${randomBytes(15).toString("base64url")}`;
      return {
        role,
        email: `${role.toLowerCase()}@tracelorn.test`,
        name: `Test ${role[0]}${role.slice(1).toLowerCase()}`,
        password,
        passwordHash: await bcrypt.hash(password, 12),
      };
    }),
  );
  await prisma.$transaction(async (tx) => {
    for (const a of accounts)
      if (await tx.user.findUnique({ where: { email: a.email } }))
        throw new Error(
          "A reserved test email is already in use; no accounts were changed.",
        );
    await tx.workspace.create({
      data: { id: workspaceId, name: "Local role testing" },
    });
    const userIds: Record<string, string> = {};
    for (const a of accounts) {
      const user = await tx.user.create({
        data: {
          name: a.name,
          email: a.email,
          passwordHash: a.passwordHash,
          role: "VIEWER",
        },
      });
      userIds[a.role] = user.id;
      await tx.workspaceMember.create({
        data: { workspaceId, userId: user.id, role: a.role },
      });
    }
    const issue = await createIssueInTransaction(
      tx,
      userIds.ADMIN!,
      {
        title: "Fictional checkout errors after a release",
        description:
          "Local testing only. Some checkout requests return errors after a release. The cause is not confirmed. Use this issue to try plans, tasks, notes, attachments, and AI explanations.",
        severity: "SEV2",
        service: "Payments",
        labels: ["local-test", "checkout"],
        dueAt: new Date(Date.now() + 86_400_000).toISOString(),
      },
      workspaceId,
    );
    await tx.incident.update({
      where: { id: issue.id },
      data: { assignedToId: userIds.RESPONDER },
    });
    await tx.issueTask.createMany({
      data: [
        {
          incidentId: issue.id,
          title: "Review the fictional error notes",
          assignedToId: userIds.RESPONDER,
        },
        {
          incidentId: issue.id,
          title: "Record how the fix was checked",
          assignedToId: userIds.ADMIN,
        },
      ],
    });
    await createIssueInTransaction(
      tx,
      userIds.ADMIN!,
      {
        title: "Try the unassigned queue",
        description:
          "A fictional request with no owner. An admin or responder can assign it; a viewer can read it.",
        severity: "SEV3",
        labels: ["local-test"],
      },
      workspaceId,
    );
    await tx.savedView.create({
      data: {
        workspaceId,
        userId: userIds.ADMIN!,
        name: "Team active issues",
        shared: true,
        filters: { queue: "active" },
      },
    });
  });
  console.info(
    JSON.stringify(
      {
        workspace: "Local role testing",
        accounts: accounts.map(({ role, email, password }) => ({
          role,
          email,
          password,
        })),
      },
      null,
      2,
    ),
  );
} catch (error) {
  console.error(
    error instanceof Error ? error.message : "Local account setup failed.",
  );
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
  await closeRateLimitRedis();
}

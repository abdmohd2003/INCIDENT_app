import "dotenv/config";
import { z } from "zod";
import bcrypt from "bcrypt";
import { prisma } from "../lib/prisma.js";

try {
  const input = z.object({
    DEMO_MODE: z.literal("false"),
    BOOTSTRAP_ADMIN_NAME: z.string().trim().min(1).max(100),
    BOOTSTRAP_ADMIN_EMAIL: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
    BOOTSTRAP_ADMIN_PASSWORD: z.string().min(12).max(72).refine((value) => Buffer.byteLength(value, "utf8") <= 72),
    BOOTSTRAP_WORKSPACE_NAME: z.string().trim().min(1).max(100),
  }).safeParse(process.env);
  if (!input.success) throw new Error("Set DEMO_MODE=false and all four BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD, BOOTSTRAP_WORKSPACE_NAME values (password 12–72 UTF-8 bytes).");
  const passwordHash = await bcrypt.hash(input.data.BOOTSTRAP_ADMIN_PASSWORD, 12);
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(739184271)`;
    if (await tx.user.count()) throw new Error("Bootstrap only runs on a database with no users. Existing accounts and roles were not changed.");
    const user = await tx.user.create({ data: { name: input.data.BOOTSTRAP_ADMIN_NAME, email: input.data.BOOTSTRAP_ADMIN_EMAIL, passwordHash, role: "VIEWER" } });
    await tx.workspace.create({ data: { name: input.data.BOOTSTRAP_WORKSPACE_NAME, members: { create: { userId: user.id, role: "ADMIN" } } } });
  });
  console.info("Workspace and its first admin created. Sign in with the supplied email and password; remove the bootstrap variables afterward.");
} catch (error) {
  // Do not include Prisma errors (which may contain submitted fields) in output.
  console.error(error instanceof Error && error.name === "Error" ? error.message : "Bootstrap failed. Check the database and configuration; no credentials have been printed.");
  process.exitCode = 1;
} finally { await prisma.$disconnect(); }

import bcrypt from "bcrypt";
import { prisma } from "../lib/prisma.js";
import { createSession } from "./session.service.js";
import { HttpError } from "../lib/http-error.js";
import { env } from "../config/env.js";
import { DEMO_VIEWER_ID } from "../demo/constants.js";
import { assertDemoDataset } from "../demo/dataset.js";

export async function registerUser(name: string, email: string, password: string) {
  if (env.DEMO_MODE || !env.REGISTRATION_ENABLED) {
    throw new HttpError(403, "REGISTRATION_DISABLED", "Registration is disabled. Explore the public demo instead.");
  }
  const normalizedEmail = email.trim().toLowerCase();
  const existingUser = await prisma.user.findUnique({ where: { email: normalizedEmail } });
  if (existingUser) throw new HttpError(409, "USER_ALREADY_EXISTS", "An account with this email already exists");
  const user = await prisma.user.create({
    data: { name, email: normalizedEmail, passwordHash: await bcrypt.hash(password, 12), role: "VIEWER" },
  });
  return createSession(user.id);
}

export async function loginUser(email: string, password: string) {
  if (env.DEMO_MODE) throw new HttpError(403, "LOGIN_DISABLED", "Use Explore demo to enter this fictional workspace.");
  const user = await prisma.user.findUnique({ where: { email: email.trim().toLowerCase() } });
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    throw new HttpError(401, "INVALID_CREDENTIALS", "Invalid email or password");
  }
  return createSession(user.id);
}

export async function enterDemo() {
  if (!env.DEMO_MODE) throw new HttpError(404, "DEMO_DISABLED", "The public demo is not enabled.");
  await assertDemoDataset(prisma);
  const user = await prisma.user.findUnique({ where: { id: DEMO_VIEWER_ID } });
  if (!user || user.role !== "VIEWER" || user.email !== "visitor@signal.example") {
    throw new HttpError(503, "DEMO_NOT_READY", "The demo is being prepared. Please try again shortly.");
  }
  return createSession(user.id, true);
}

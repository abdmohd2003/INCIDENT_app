import { createHash, randomBytes } from "node:crypto";
import bcrypt from "bcrypt";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { HttpError } from "../lib/http-error.js";
import { sendEmail, isEmailDeliveryEnabled } from "./email.service.js";
import { disconnectSession } from "../realtime/socket.js";
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
export async function requestAccountToken(
  email: string,
  kind: "reset" | "verify",
  deliver = sendEmail,
) {
  if (!isEmailDeliveryEnabled() && deliver === sendEmail)
    throw new HttpError(
      503,
      "EMAIL_UNAVAILABLE",
      "Email delivery is not configured. Ask the workspace administrator for help.",
    );
  const user = await prisma.user.findUnique({
    where: { email: email.trim().toLowerCase() },
  });
  if (!user || (kind === "verify" && user.emailVerifiedAt)) return;
  const recent = await prisma.accountToken.findFirst({
    where: {
      userId: user.id,
      kind,
      createdAt: { gt: new Date(Date.now() - 60_000) },
    },
  });
  if (recent) return;
  const token = randomBytes(32).toString("base64url");
  const record = await prisma.accountToken.create({
    data: {
      userId: user.id,
      kind,
      tokenHash: hash(token),
      expiresAt: new Date(Date.now() + 30 * 60_000),
    },
  });
  const url = new URL("/account-help", env.corsOrigins[0]);
  url.hash = `${kind}:${token}`;
  try {
    await deliver({
      to: user.email,
      subject:
        kind === "reset"
          ? "Reset your Tracelorn password"
          : "Verify your Tracelorn email",
      text: `Open this link to ${kind === "reset" ? "reset your password" : "verify your email"}: ${url.toString()}\nThis single-use link expires in 30 minutes. If you did not request it, ignore this message.`,
    });
  } catch {
    await prisma.accountToken.deleteMany({ where: { id: record.id } });
    throw new HttpError(
      503,
      "EMAIL_UNAVAILABLE",
      "The email could not be sent. Try again later.",
    );
  }
}
export async function consumeAccountToken(
  token: string,
  kind: "reset" | "verify",
  password?: string,
) {
  const passwordHash =
    kind === "reset" && password ? await bcrypt.hash(password, 12) : undefined;
  const sessions = await prisma.$transaction(async (tx) => {
    const record = await tx.accountToken.findUnique({
      where: { tokenHash: hash(token) },
    });
    if (
      !record ||
      record.kind !== kind ||
      record.expiresAt <= new Date() ||
      (kind === "reset" && !passwordHash)
    )
      throw new HttpError(
        400,
        "INVALID_LINK",
        "This link is invalid, expired, or has already been used.",
      );
    const consumed = await tx.accountToken.deleteMany({
      where: { id: record.id, expiresAt: { gt: new Date() } },
    });
    if (!consumed.count)
      throw new HttpError(
        400,
        "INVALID_LINK",
        "This link has already been used.",
      );
    if (kind === "verify") {
      await tx.user.update({
        where: { id: record.userId },
        data: { emailVerifiedAt: new Date() },
      });
      return [];
    }
    await tx.user.update({
      where: { id: record.userId },
      data: { passwordHash },
    });
    const sessions = await tx.authSession.findMany({
      where: { userId: record.userId },
      select: { id: true },
    });
    await tx.authSession.deleteMany({ where: { userId: record.userId } });
    await tx.accountToken.deleteMany({ where: { userId: record.userId } });
    return sessions;
  });
  sessions.forEach((s) => disconnectSession(s.id));
}

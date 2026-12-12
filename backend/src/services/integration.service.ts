import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { env } from "../config/env.js";
export function encryptSecret(secret: string) {
  const key = createHash("sha256")
    .update(env.API_PROXY_SECRET ?? "")
    .digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(secret, "utf8"),
    cipher.final(),
  ]);
  return [iv, cipher.getAuthTag(), encrypted]
    .map((v) => v.toString("base64url"))
    .join(".");
}
export function verifyGitHubSignature(
  cipherText: string,
  raw: Buffer,
  signature: string,
) {
  try {
    const [iv, tag, encrypted] = cipherText
      .split(".")
      .map((v) => Buffer.from(v, "base64url"));
    const key = createHash("sha256")
      .update(env.API_PROXY_SECRET ?? "")
      .digest();
    const cipher = createDecipheriv("aes-256-gcm", key, iv!);
    cipher.setAuthTag(tag!);
    const secret = Buffer.concat([cipher.update(encrypted!), cipher.final()]);
    const expected = `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
    const a = Buffer.from(expected),
      b = Buffer.from(signature);
    return a.length === b.length && timingSafeEqual(a, b);
  } catch {
    return false;
  }
}

import { expect, test } from "bun:test";
import { redactCredentials } from "../src/ai/redact.js";
import { buildExplanationSource } from "../src/ai/explanation.source.js";

test("removes recognizable credentials while retaining useful investigation text", () => {
  const tokens = ["sk-or-v1-" + "a".repeat(40), "gsk_" + "b".repeat(40), "AKIA" + "C".repeat(16)];
  const text = `Checkout errors at 18%. ${tokens.join(" ")} Authorization: Bearer private-token-123456 password="do not send" postgresql://user:secret@db.example/db`;
  const safe = redactCredentials(text);
  for (const secret of [...tokens, "private-token-123456", "do not send", "user:secret"]) expect(safe).not.toContain(secret);
  expect(safe).toContain("Checkout errors at 18%.");
  expect(redactCredentials("Root cause is not confirmed.")).toBe("Root cause is not confirmed.");
});

test("redacts before clipping, including the title and credentials crossing the excerpt boundary", () => {
  const key = "sk-or-v1-" + "a".repeat(80);
  const { source } = buildExplanationSource({ id: "test", title: `Errors ${key}`, description: "x".repeat(1190) + ` ${key}`, status: "OPEN", severity: "SEV2", createdAt: new Date(), updatedAt: new Date(), resolvedAt: null, assignedToId: null, comments: [], events: [], _count: { comments: 0, events: 0 } });
  expect(source.redacted).toBe(true); expect(source.truncated).toBe(true);
  expect(JSON.stringify(source)).not.toContain("sk-or-v1-");
  expect(source.evidence.every((item) => item.text.length <= 1200)).toBe(true);
});

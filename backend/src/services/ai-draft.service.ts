import type { JobGuard } from "../serverless/job-guard.js";
import { JobLeaseLost } from "../serverless/job-guard.js";
import { enqueueDurableAI } from "../serverless/jobs.js";
import { createHash } from "node:crypto";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { rateLimitRedis, redisPrefix } from "../lib/redis.js";
import { HttpError } from "../lib/http-error.js";
import { redactCredentials } from "../ai/redact.js";
import {
  AI_ERROR_MESSAGES,
  AI_WORKER_HEALTH_KEY,
  type ExplanationJob,
  type ExplanationSource,
} from "../ai/explanation.types.js";
import { generateExplanation } from "../ai/explanation.provider.js";
import {
  configuredAIModel,
  getExplanationQueue,
} from "../queues/explanation.queue.js";
import { reserveBudget } from "./explanation.service.js";
import { logger } from "../lib/logger.js";
export const draftHash = (source: ExplanationSource) =>
  createHash("sha256")
    .update(
      `issue-draft-v2:${JSON.stringify(source, (_key, value) => (value && typeof value === "object" && !Array.isArray(value) ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : value))}`,
    )
    .digest("hex");
export async function requestAIDraft(
  notes: string,
  actor: { id: string; workspaceId: string; sessionId: string },
) {
  if (!env.AI_ENABLED)
    throw new HttpError(409, "AI_DISABLED", "AI drafting is disabled.");
  const safe = redactCredentials(notes);
  const source: ExplanationSource = {
    incidentId: "unstructured-issue-draft",
    title: "Unstructured issue report",
    status: "OPEN",
    severity: "SEV3",
    truncated: safe.length > 6000,
    redacted: safe !== notes,
    evidence: [
      {
        id: "incident",
        kind: "incident",
        text: "An unstructured report is being reviewed before an issue is created.",
        createdAt: null,
      },
      {
        id: "description",
        kind: "description",
        text: safe.slice(0, 6000),
        createdAt: null,
      },
    ],
  };
  const identity = {
    workspaceId: actor.workspaceId,
    userId: actor.id,
    sourceHash: draftHash(source),
    provider: env.AI_PROVIDER,
    model: configuredAIModel(),
  };
  await prisma.aIDraft.createMany({ data: [identity], skipDuplicates: true });
  const record = await prisma.aIDraft.findUniqueOrThrow({
    where: { workspaceId_userId_sourceHash_provider_model: identity },
  });
  if (record.status === "READY") return { id: record.id, cached: true };
  if (env.HOSTING_MODE === "serverless")
    return enqueueDurableAI("DRAFT", record.id, actor, {
      explanationId: record.id,
      draftId: record.id,
      workspaceId: actor.workspaceId,
      source,
    });
  if (
    (await rateLimitRedis.get(`${redisPrefix}:${AI_WORKER_HEALTH_KEY}`)) !== "1"
  )
    throw new HttpError(
      503,
      "AI_WORKER_UNAVAILABLE",
      "Start the AI worker before drafting an issue.",
    );
  const lock = `${redisPrefix}:ai-draft-enqueue:${record.id}`,
    token = crypto.randomUUID();
  if ((await rateLimitRedis.set(lock, token, "EX", 15, "NX")) !== "OK")
    return { id: record.id, cached: false };
  try {
    const queue = getExplanationQueue(),
      job = await queue.getJob(record.id),
      state = await job?.getState();
    if (
      state &&
      ["active", "waiting", "delayed", "prioritized"].includes(state)
    )
      return { id: record.id, cached: false };
    await reserveBudget(actor.sessionId, actor.workspaceId);
    if (job) await job.remove();
    await prisma.aIDraft.update({
      where: { id: record.id },
      data: { status: "QUEUED", errorCode: null },
    });
    await queue.add(
      "draft-issue",
      {
        explanationId: record.id,
        draftId: record.id,
        workspaceId: actor.workspaceId,
        source,
      },
      { jobId: record.id },
    );
  } catch (error) {
    await prisma.aIDraft.updateMany({
      where: { id: record.id, status: { not: "READY" } },
      data: { status: "FAILED", errorCode: "AI_UNAVAILABLE" },
    });
    if (error instanceof HttpError) throw error;
    throw new HttpError(
      503,
      "AI_UNAVAILABLE",
      "The issue draft could not be queued.",
    );
  } finally {
    await rateLimitRedis.eval(
      "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
      1,
      lock,
      token,
    );
  }
  return { id: record.id, cached: false };
}
export async function processAIDraft(
  data: ExplanationJob,
  fetcher: typeof fetch,
  guard: JobGuard = (action) => action(prisma),
) {
  const record = await prisma.aIDraft.findUnique({
    where: { id: data.draftId },
  });
  if (!record || record.status === "READY") return;
  const member = await prisma.workspaceMember.findUnique({
    where: {
      workspaceId_userId: {
        workspaceId: record.workspaceId,
        userId: record.userId,
      },
    },
  });
  if (
    !member ||
    member.role === "VIEWER" ||
    record.workspaceId !== data.workspaceId ||
    record.sourceHash !== draftHash(data.source) ||
    record.provider !== env.AI_PROVIDER ||
    record.model !== configuredAIModel()
  ) {
    await guard((tx) =>
      tx.aIDraft.update({
        where: { id: record.id },
        data: { status: "FAILED", errorCode: "AI_CONFIGURATION" },
      }),
    );
    return;
  }
  await guard((tx) =>
    tx.aIDraft.update({
      where: { id: record.id },
      data: { status: "PROCESSING", errorCode: null },
    }),
  );
  try {
    const result = await generateExplanation(
      data.source,
      {
        provider: env.AI_PROVIDER,
        model: record.model,
        purpose: "draft",
        apiKey:
          env.AI_PROVIDER === "openrouter"
            ? env.OPENROUTER_API_KEY
            : env.GROQ_API_KEY,
        openRouterPolicy: {
          maxPromptPrice: env.OPENROUTER_MAX_PROMPT_PRICE,
          maxCompletionPrice: env.OPENROUTER_MAX_COMPLETION_PRICE,
          reasoningEffort: env.OPENROUTER_REASONING_EFFORT,
        },
        timeoutMs: env.AI_TIMEOUT_MS,
        mockScenario: env.AI_MOCK_SCENARIO,
        mockDelayMs: env.AI_MOCK_DELAY_MS,
      },
      fetcher,
    );
    await guard((tx) =>
      tx.aIDraft.update({
        where: { id: record.id },
        data: {
          status: "READY",
          result: {
            title: result.summary.text.slice(0, 200),
            description: [
              result.impact.text,
              ...result.developments.map((f) => f.text),
              "Missing information:",
              ...result.unknowns,
            ].join("\n\n"),
            explanation: result,
            evidence: data.source.evidence,
            redacted: data.source.redacted ?? false,
            truncated: data.source.truncated,
          },
        },
      }),
    );
  } catch (error) {
    if (error instanceof JobLeaseLost) throw error;
    const code =
      error instanceof Error && error.message in AI_ERROR_MESSAGES
        ? error.message
        : "AI_UNAVAILABLE";
    await guard((tx) =>
      tx.aIDraft.update({
        where: { id: record.id },
        data: { status: "FAILED", errorCode: code },
      }),
    );
    logger.warn({ draftId: record.id, code }, "AI issue draft failed");
    // A user-reviewed draft makes one provider attempt; retries are explicit.
  }
}

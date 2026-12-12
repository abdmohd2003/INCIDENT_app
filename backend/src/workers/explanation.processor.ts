import type { JobGuard } from "../serverless/job-guard.js";
import { JobLeaseLost } from "../serverless/job-guard.js";
import { processAIDraft } from "../services/ai-draft.service.js";
import { UnrecoverableError, type Job } from "bullmq";
import { prisma } from "../lib/prisma.js";
import { env } from "../config/env.js";
import { generateExplanation } from "../ai/explanation.provider.js";
import {
  AIProviderError,
  type ExplanationJob,
} from "../ai/explanation.types.js";
import { logger } from "../lib/logger.js";
import { configuredAIModel } from "../queues/explanation.queue.js";
import { PROMPT_VERSION } from "../ai/explanation.types.js";

export const createExplanationProcessor =
  (
    fetcher: typeof fetch = fetch,
    guard: JobGuard = (action) => action(prisma),
  ) =>
  async (job: Job<ExplanationJob>) => {
    if (job.data.draftId) return processAIDraft(job.data, fetcher, guard);
    const record = await prisma.incidentExplanation.findUnique({
      where: { id: job.data.explanationId },
      include: { incident: { select: { workspaceId: true } } },
    });
    if (!record) throw new UnrecoverableError("AI_RECORD_REMOVED");
    if (record.status === "READY") return; // Redelivery after a worker restart must not call the provider again.
    if (
      record.incidentId !== job.data.source.incidentId ||
      record.incident.workspaceId !== job.data.workspaceId ||
      record.provider !== env.AI_PROVIDER ||
      record.model !== configuredAIModel() ||
      record.promptVersion !== PROMPT_VERSION
    ) {
      await guard((tx) =>
        tx.incidentExplanation.update({
          where: { id: record.id },
          data: { status: "FAILED", errorCode: "AI_CONFIGURATION" },
        }),
      );
      throw new UnrecoverableError("AI_CONFIGURATION");
    }
    await guard((tx) =>
      tx.incidentExplanation.update({
        where: { id: record.id },
        data: { status: "PROCESSING", errorCode: null },
      }),
    );
    try {
      const explanation = await generateExplanation(
        job.data.source,
        {
          provider: env.AI_PROVIDER,
          model: record.model,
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
        tx.incidentExplanation.update({
          where: { id: record.id },
          data: {
            status: "READY",
            generatedAt: new Date(),
            errorCode: null,
            result: {
              explanation,
              evidence: job.data.source.evidence,
              truncated: job.data.source.truncated,
              redacted: job.data.source.redacted ?? false,
            },
          },
        }),
      );
      logger.info(
        {
          explanationId: record.id,
          provider: record.provider,
          attempt: job.attemptsMade + 1,
        },
        "Issue explanation saved",
      );
    } catch (error) {
      if (error instanceof JobLeaseLost) throw error;
      const failure =
        error instanceof AIProviderError
          ? error
          : new AIProviderError("AI_UNAVAILABLE", true);
      if (failure.reason)
        logger.warn(
          {
            explanationId: record.id,
            provider: record.provider,
            code: failure.code,
            reason: failure.reason,
          },
          "AI response rejected",
        );
      const retry =
        failure.retryable && job.attemptsMade + 1 < (job.opts.attempts ?? 1);
      await guard((tx) =>
        tx.incidentExplanation.update({
          where: { id: record.id },
          data: {
            status: retry ? "QUEUED" : "FAILED",
            errorCode: retry ? null : failure.code,
          },
        }),
      );
      // Provider bodies, prompts, and API keys must never be attached to errors or logs.
      if (!failure.retryable) throw new UnrecoverableError(failure.code);
      throw new Error(failure.code);
    }
  };

export const processExplanation = createExplanationProcessor();

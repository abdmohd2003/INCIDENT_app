import { env } from "../config/env.js";
import { generateExplanation } from "../ai/explanation.provider.js";
import { AIProviderError, type ExplanationSource } from "../ai/explanation.types.js";

try {
  if (process.env.AI_LIVE_TEST !== "true" || !env.AI_ENABLED || env.AI_PROVIDER === "mock") throw new Error("Set AI_LIVE_TEST=true and enable a live provider to allow this single inference request.");
  const source: ExplanationSource = {
    incidentId: "fictional-smoke-test", title: "Fictional checkout errors", status: "INVESTIGATING", severity: "SEV2", truncated: false,
    evidence: [
      { id: "incident", kind: "incident", text: "Fictional checkout errors. Recorded status: INVESTIGATING. Severity: SEV2.", createdAt: null },
      { id: "description", kind: "description", text: "In this fictional test, 18% of checkout requests failed after a release. The cause is not confirmed and recovery has not been recorded.", createdAt: null },
    ],
  };
  const result = await generateExplanation(source, {
    provider: env.AI_PROVIDER, model: env.AI_MODEL, apiKey: env.AI_PROVIDER === "openrouter" ? env.OPENROUTER_API_KEY : env.GROQ_API_KEY,
    openRouterPolicy: { maxPromptPrice: env.OPENROUTER_MAX_PROMPT_PRICE, maxCompletionPrice: env.OPENROUTER_MAX_COMPLETION_PRICE, reasoningEffort: env.OPENROUTER_REASONING_EFFORT },
    timeoutMs: env.AI_TIMEOUT_MS, mockScenario: "success", mockDelayMs: 0,
  });
  console.info(JSON.stringify({ provider: env.AI_PROVIDER, model: env.AI_MODEL, result }, null, 2));
  console.info("One live request completed and passed structural/citation checks. Review accuracy against the fictional evidence above; this is not a quality benchmark.");
} catch (error) {
  console.error(error instanceof AIProviderError ? error.code : "Live AI test not permitted or configured. Check AI_ENABLED, AI_PROVIDER and AI_LIVE_TEST.");
  if (error instanceof AIProviderError && error.reason) {
    console.error(`Validation reason: ${error.reason}`);
    if (error.reason === "output_truncated") console.error("The model exhausted its output budget. For Muse Ember, set OPENROUTER_REASONING_EFFORT=low and recreate both api and ai-worker. Do not disable validation or enable paid fallback.");
  }
  process.exitCode = 1;
}

import { env } from "../config/env.js";
import { checkOpenRouterModel } from "../ai/openrouter.js";
import { AIProviderError } from "../ai/explanation.types.js";

try {
  if (!env.AI_ENABLED || env.AI_PROVIDER !== "openrouter") throw new Error("Enable AI_PROVIDER=openrouter before checking the selected model.");
  const result = await checkOpenRouterModel(env.AI_MODEL, { maxPromptPrice: env.OPENROUTER_MAX_PROMPT_PRICE, maxCompletionPrice: env.OPENROUTER_MAX_COMPLETION_PRICE, reasoningEffort: env.OPENROUTER_REASONING_EFFORT });
  console.info(JSON.stringify({ model: env.AI_MODEL, ...result, inferenceRequests: 0 }));
  if (!result.compatibleEndpoints) throw new Error("No serving endpoint advertises structured output within the configured prices. Choose another model or explicitly adjust the price limits.");
  console.info("Metadata check passed. Privacy routing, account quota, credentials and answer quality still require a live test.");
} catch (error) {
  console.error(error instanceof AIProviderError ? error.code : error instanceof Error ? error.message : "AI check failed");
  process.exitCode = 1;
}

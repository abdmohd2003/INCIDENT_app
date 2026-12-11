import { AIProviderError } from "./explanation.types.js";

export const OPENROUTER_API = "https://openrouter.ai/api/v1";

export type OpenRouterPolicy = {
  maxPromptPrice: number;
  maxCompletionPrice: number;
  reasoningEffort?: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";
};

// Pin a concrete model. Routers, online variants and plugins can change the model,
// evidence source or cost without a corresponding change to our saved identity.
export function isPinnedOpenRouterModel(model: string) {
  return /^[a-z0-9][a-z0-9._-]*\/[a-z0-9][a-z0-9._-]*(?::free)?$/i.test(model)
    && !model.toLowerCase().startsWith("openrouter/");
}

export function openRouterPreferences(policy?: OpenRouterPolicy) {
  return {
    require_parameters: true,
    allow_fallbacks: true,
    data_collection: "deny" as const,
    // Prices are USD per million tokens. The default cannot select paid inference.
    // Also exclude per-request charges, which are independent of token prices.
    max_price: { prompt: policy?.maxPromptPrice ?? 0, completion: policy?.maxCompletionPrice ?? 0, request: 0 },
  };
}

// Metadata only: no incident text or inference request is sent by this check.
// Provider privacy policies remain enforced by the actual generation request.
export async function checkOpenRouterModel(model: string, policy: OpenRouterPolicy, fetcher: typeof fetch = fetch) {
  if (!isPinnedOpenRouterModel(model)) throw new AIProviderError("AI_CONFIGURATION");
  const [author, slug] = model.split("/");
  let response: Response;
  try {
    response = await fetcher(`${OPENROUTER_API}/models/${author}/${encodeURIComponent(slug!)}/endpoints`, {
      redirect: "error", signal: AbortSignal.timeout(10_000),
    });
  } catch { throw new AIProviderError("AI_UNAVAILABLE"); }
  if (!response.ok) throw new AIProviderError(response.status === 404 ? "AI_CONFIGURATION" : "AI_UNAVAILABLE");
  try {
    const body = await response.json() as { data?: { endpoints?: {
      supported_parameters?: string[];
      status?: number;
      pricing?: { prompt?: string; completion?: string; request?: string };
    }[] } };
    const endpoints = body.data?.endpoints;
    if (!Array.isArray(endpoints)) throw new AIProviderError("AI_INVALID_OUTPUT");
    const compatible = endpoints.filter((endpoint) => {
      const parameters = endpoint.supported_parameters;
      const prompt = Number(endpoint.pricing?.prompt ?? NaN) * 1_000_000;
      const completion = Number(endpoint.pricing?.completion ?? NaN) * 1_000_000;
      const request = Number(endpoint.pricing?.request ?? 0);
      return endpoint.status === 0 && Array.isArray(parameters) && parameters.includes("response_format") && parameters.includes("structured_outputs")
        && (!policy.reasoningEffort || parameters.includes("reasoning"))
        && Number.isFinite(prompt) && prompt >= 0 && prompt <= policy.maxPromptPrice
        && Number.isFinite(completion) && completion >= 0 && completion <= policy.maxCompletionPrice
        && request === 0;
    });
    return { servingEndpoints: endpoints.filter((endpoint) => endpoint.status === 0).length, compatibleEndpoints: compatible.length };
  } catch (error) {
    if (error instanceof AIProviderError) throw error;
    throw new AIProviderError("AI_INVALID_OUTPUT");
  }
}

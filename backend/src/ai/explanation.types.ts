import { z } from "zod";

export const PROMPT_VERSION = "explain-v4";
export const EXPLANATION_QUEUE = "incident-explanations";
export const AI_WORKER_HEALTH_KEY = "health:ai-worker";

const factSchema = z
  .object({
    text: z.string().trim().min(1).max(1200),
    evidenceIds: z.array(z.string().min(1).max(100)).max(8),
  })
  .strict();

export const explanationSchema = z
  .object({
    summary: factSchema,
    impact: factSchema,
    developments: z.array(factSchema).max(5),
    unknowns: z.array(z.string().trim().min(1).max(600)).max(5),
  })
  .strict();

export type Explanation = z.infer<typeof explanationSchema>;
export type Evidence = {
  id: string;
  kind: "incident" | "description" | "comment" | "event";
  text: string;
  createdAt: string | null;
};
export type ExplanationSource = {
  incidentId: string;
  title: string;
  status: string;
  severity: string;
  evidence: Evidence[];
  truncated: boolean;
  redacted?: boolean;
};
export type ExplanationJob = {
  draftId?: string;
  explanationId: string;
  workspaceId: string;
  source: ExplanationSource;
};
export type StoredExplanation = {
  explanation: Explanation;
  evidence: Evidence[];
  truncated: boolean;
  redacted?: boolean;
};

export type AIValidationReason =
  | "output_truncated"
  | "unfinished_response"
  | "empty_response"
  | "invalid_json"
  | "schema_mismatch"
  | "unknown_evidence"
  | "uncited_claim";

export class AIProviderError extends Error {
  constructor(
    public readonly code: string,
    public readonly retryable = false,
    public readonly reason?: AIValidationReason,
  ) {
    super(code);
    this.name = "AIProviderError";
  }
}

export const AI_ERROR_MESSAGES: Record<string, string> = {
  AI_TIMEOUT: "The explanation took too long. Try again in a moment.",
  AI_RATE_LIMITED:
    "The AI service has reached its request allowance. Saved explanations are still available. Try again after the provider allowance resets.",
  AI_CREDITS_EXHAUSTED:
    "The AI account has insufficient credits. Saved explanations are still available. Contact the workspace owner.",
  AI_DAILY_LIMIT:
    "The workspace has used its daily AI allowance. Saved explanations are still available. Try again after the allowance resets.",
  AI_INVALID_OUTPUT: "The AI response could not be verified. Please try again.",
  AI_UNAVAILABLE:
    "The AI service is temporarily unavailable. Please try again shortly.",
  AI_CONFIGURATION:
    "The AI service needs configuration. Contact the workspace owner.",
};

export function validateExplanation(
  value: unknown,
  source: ExplanationSource,
): Explanation {
  const parsed = explanationSchema.safeParse(value);
  if (!parsed.success)
    throw new AIProviderError("AI_INVALID_OUTPUT", false, "schema_mismatch");
  const validIds = new Set(source.evidence.map((item) => item.id));
  for (const fact of [
    parsed.data.summary,
    parsed.data.impact,
    ...parsed.data.developments,
  ]) {
    if (fact.evidenceIds.some((id) => !validIds.has(id)))
      throw new AIProviderError("AI_INVALID_OUTPUT", false, "unknown_evidence");
    if (fact.evidenceIds.length === 0 && !/^not recorded\b/i.test(fact.text))
      throw new AIProviderError("AI_INVALID_OUTPUT", false, "uncited_claim");
  }
  return parsed.data;
}

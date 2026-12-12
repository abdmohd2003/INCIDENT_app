import { apiClient } from "@/lib/api/client";

export type ExplanationFact = { text: string; evidenceIds: string[] };
export type ExplanationEvidence = { id: string; kind: "incident" | "description" | "comment" | "event"; text: string; createdAt: string | null };
export type ExplanationResponse = {
  enabled: boolean;
  provider?: "mock" | "groq" | "openrouter";
  model?: string;
  workerAvailable: boolean;
  status: "disabled" | "idle" | "queued" | "processing" | "ready" | "failed";
  stale: boolean;
  record: null | {
    id: string; generatedAt: string | null; createdAt: string;
    errorCode: string | null; errorMessage: string | null;
    result: null | {
      explanation: { summary: ExplanationFact; impact: ExplanationFact; developments: ExplanationFact[]; unknowns: string[] };
      evidence: ExplanationEvidence[]; truncated: boolean; redacted?: boolean;
    };
  };
};

export const getExplanation = (id: string) => apiClient<ExplanationResponse>(`/incidents/${id}/explanation`);
export const requestExplanation = (id: string) => apiClient<{ id: string; cached: boolean }>(`/incidents/${id}/explanation`, { method: "POST" });

// Best-effort credential minimization, not a complete data-loss-prevention system.
// Run before clipping so a token crossing an excerpt boundary cannot be half-sent.
export function redactCredentials(text: string) {
  return text
    .replace(/\b(?:sk-or-v1-|sk-|gsk_)[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_KEY]")
    .replace(/\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g, "[REDACTED_KEY]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{8,}={0,2}/gi, "Bearer [REDACTED_TOKEN]")
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, "[REDACTED_TOKEN]")
    .replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]+:[^\s/@]+@/gi, "$1[REDACTED_CREDENTIALS]@")
    .replace(/(\b(?:password|passwd|api[-_ ]?key|access[-_ ]?token|secret)\b\s*[:=]\s*)(?:"[^"\n]*"|'[^'\n]*'|[^\s,;]+)/gi, "$1[REDACTED_SECRET]");
}

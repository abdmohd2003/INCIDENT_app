type ApiRequestOptions = RequestInit & { skipAuth?: boolean };
export async function apiClient<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  const { skipAuth = false, ...requestOptions } = options;
  const headers = new Headers(requestOptions.headers);
  if (requestOptions.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`/api/v1${path}`, { ...requestOptions, headers, credentials: "same-origin", cache: "no-store" });
  } catch { throw new Error("Unable to reach the server. Check your connection and try again."); }
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && !skipAuth) window.dispatchEvent(new Event("incident:session-expired"));
    const code = data?.error?.code;
    if (code === "INVALID_CREDENTIALS") throw new Error("Invalid email or password. Check your details and try again.");
    if (response.status === 429) throw new Error(typeof code === "string" && code.startsWith("AI_") ? data?.error?.message ?? "The AI allowance has been reached." : "Too many requests. Wait a minute and try again.");
    if (response.status >= 500) throw new Error("The service is temporarily unavailable. Please try again shortly.");
    throw new Error(data?.error?.message ?? data?.message ?? "Request failed. Please try again.");
  }
  return data as T;
}

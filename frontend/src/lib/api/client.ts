import {
  clearStoredSession,
  getStoredSession,
} from "@/lib/auth/session";

const API_BASE_URL =
  typeof window === "undefined"
    ? process.env.API_INTERNAL_URL ??
      process.env.NEXT_PUBLIC_API_URL ??
      "http://localhost:3000/api/v1"
    : process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000/api/v1";

type ApiRequestOptions = RequestInit & {
  skipAuth?: boolean;
};

export async function apiClient<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { skipAuth = false, ...requestOptions } = options;

  const headers = new Headers(requestOptions.headers);

  if (!headers.has("Content-Type") && requestOptions.body) {
    headers.set("Content-Type", "application/json");
  }

  if (!skipAuth) {
    const session = getStoredSession();

    if (session?.token) {
      headers.set("Authorization", `Bearer ${session.token}`);
    }
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      ...requestOptions,
      headers,
    });
  } catch {
    throw new Error("Unable to reach the server. Check your connection and try again.");
  }

  if (response.status === 401 && !skipAuth) {
    clearStoredSession();

    if (typeof window !== "undefined") {
      const currentPath =
        window.location.pathname + window.location.search;

      if (currentPath !== "/login") {
        // A hard navigation also discards cached authenticated data after expiry.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.href = `/login?redirect=${encodeURIComponent(
          currentPath,
        )}`;
      }
    }

    throw new Error("Unauthorized");
  }

  const data: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const code = typeof data === "object" && data !== null && "error" in data
      && typeof data.error === "object" && data.error !== null && "code" in data.error
      && typeof data.error.code === "string" ? data.error.code : "";

    if (code === "INVALID_CREDENTIALS") {
      throw new Error("Invalid email or password. Please check your details and try again.");
    }
    if (code === "VALIDATION_ERROR") {
      throw new Error("Please check the form fields and try again.");
    }
    if (response.status >= 500) {
      throw new Error("Something went wrong on our side. Please try again shortly.");
    }

    const message = typeof data === "object" && data !== null && "message" in data
      && typeof data.message === "string" ? data.message : "Request failed. Please try again.";
    throw new Error(message);
  }

  return data as T;
}

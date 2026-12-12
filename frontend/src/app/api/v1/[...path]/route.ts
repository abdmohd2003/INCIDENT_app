import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { isIP } from "node:net";

const cookieName =
  process.env.NODE_ENV === "production"
    ? "__Host-incident-session"
    : "incident-session";
const mutationMethods = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const headers = {
  "Cache-Control": "no-store",
  "X-Content-Type-Options": "nosniff",
};
const failure = (status: number, message: string) =>
  NextResponse.json({ message }, { status, headers });

async function proxy(
  request: NextRequest,
  context: { params: Promise<{ path: string[] }> },
) {
  const { path } = await context.params;
  if (
    !path.length ||
    ![
      "auth",
      "incidents",
      "users",
      "notifications",
      "workspaces",
      "productivity",
    ].includes(path[0])
  )
    return failure(404, "Route not found");
  if (path.some((part) => !/^[a-zA-Z0-9_-]+$/.test(part)))
    return failure(400, "Invalid request path");
  if (mutationMethods.has(request.method)) {
    const expectedOrigin = process.env.APP_ORIGIN ?? request.nextUrl.origin;
    if (request.headers.get("origin") !== expectedOrigin)
      return failure(403, "Request origin is not allowed");
  }
  const apiUrl =
    process.env.API_INTERNAL_URL ??
    (process.env.HOSTING_MODE === "serverless" && process.env.APP_ORIGIN
      ? `${process.env.APP_ORIGIN}/_api/api/v1`
      : "http://localhost:3000/api/v1");
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  const upstreamHeaders = new Headers({ "Content-Type": "application/json" });
  if (token) upstreamHeaders.set("Authorization", `Bearer ${token}`);
  if (process.env.API_PROXY_SECRET)
    upstreamHeaders.set("X-Proxy-Secret", process.env.API_PROXY_SECRET);
  // The API trusts only this authenticated proxy. Take the hop appended by the hosting ingress.
  if (process.env.TRUST_FRONTEND_PROXY === "true") {
    const clientIp =
      process.env.HOSTING_MODE === "serverless"
        ? request.headers.get("x-nf-client-connection-ip")
        : request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim();
    if (clientIp && isIP(clientIp))
      upstreamHeaders.set("X-Forwarded-For", clientIp);
  }
  let body: string | undefined;
  if (mutationMethods.has(request.method) && request.body) {
    const reader = request.body.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > 1_048_576) {
        await reader.cancel();
        return failure(413, "Request body is too large");
      }
      chunks.push(chunk.value);
    }
    body = Buffer.concat(chunks).toString("utf8");
  }
  const route = path.join("/");
  try {
    const result = await fetch(
      `${apiUrl.replace(/\/$/, "")}/${route}${request.nextUrl.search}`,
      {
        method: request.method,
        headers: upstreamHeaders,
        body: body || undefined,
        cache: "no-store",
        redirect: "error",
        signal: AbortSignal.timeout(
          process.env.HOSTING_MODE === "serverless" ? 25_000 : 10_000,
        ),
      },
    );
    const data = await result
      .json()
      .catch(() => ({ message: "The API returned an invalid response" }));
    const responseHeaders = new Headers(headers);
    const retryAfter = result.headers.get("retry-after");
    if (retryAfter) responseHeaders.set("Retry-After", retryAfter);
    const authResponse =
      request.method === "POST" &&
      ([
        "auth/login",
        "auth/register",
        "auth/demo",
        "workspaces/invitations/accept",
      ].includes(route) ||
        /^workspaces\/c[a-z0-9]+\/switch$/.test(route));
    if (authResponse && result.ok) {
      if (
        typeof data.token !== "string" ||
        !data.user ||
        typeof data.workspace?.id !== "string" ||
        typeof data.workspace?.name !== "string" ||
        !Number.isFinite(Date.parse(data.expiresAt))
      )
        return failure(502, "Invalid session response");
      const response = NextResponse.json(
        {
          user: data.user,
          workspace: data.workspace,
          isDemo: data.isDemo,
          expiresAt: data.expiresAt,
        },
        { status: result.status, headers: responseHeaders },
      );
      response.cookies.set(cookieName, data.token, {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        expires: new Date(data.expiresAt),
      });
      return response;
    }
    const loggedOut =
      route === "auth/logout" &&
      request.method === "POST" &&
      (result.ok || result.status === 401);
    const response = NextResponse.json(loggedOut ? { success: true } : data, {
      status: loggedOut ? 200 : result.status,
      headers: responseHeaders,
    });
    if (loggedOut || result.status === 401)
      response.cookies.set(cookieName, "", {
        httpOnly: true,
        secure: process.env.NODE_ENV === "production",
        sameSite: "strict",
        path: "/",
        maxAge: 0,
      });
    return response;
  } catch {
    return failure(
      503,
      "The service is temporarily unavailable. Please try again shortly.",
    );
  }
}
export {
  proxy as GET,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
};

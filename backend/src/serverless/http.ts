import { isIP } from "node:net";
import { timingSafeEqual } from "node:crypto";
import serverless from "serverless-http";
import app from "../app.js";
import { env } from "../config/env.js";
import { requestEffects } from "./request-scope.js";
import { dispatchPendingJobs } from "./jobs.js";

const handler = serverless(app, { binary: true });
const maxBody = 1_048_576;
export async function api(request: Request, clientIp: string) {
  const url = new URL(request.url);
  const headers = Object.fromEntries(request.headers);
  const supplied = Buffer.from(headers["x-proxy-secret"] ?? ""),
    expected = Buffer.from(env.API_PROXY_SECRET ?? "");
  const isProxy =
    expected.length >= 32 &&
    supplied.length === expected.length &&
    timingSafeEqual(supplied, expected);
  // The Next proxy forwards the ingress's client address only after authenticating itself.
  const forwarded = headers["x-forwarded-for"] ?? "";
  headers["x-forwarded-for"] =
    isProxy && isIP(forwarded)
      ? forwarded
      : isIP(clientIp)
        ? clientIp
        : "127.0.0.1";
  const reader = request.body?.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (reader)
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > maxBody) {
        await reader.cancel();
        return Response.json(
          { message: "Request body is too large" },
          { status: 413 },
        );
      }
      chunks.push(chunk.value);
    }
  return requestEffects.run({ dispatch: false }, async () => {
    const result = (await handler(
      {
        httpMethod: request.method,
        path:
          url.pathname.replace(
            /^\/(?:_api|\.netlify\/functions\/api)(?=\/|$)/,
            "",
          ) || "/",
        headers,
        multiValueQueryStringParameters: Object.fromEntries(
          [...new Set(url.searchParams.keys())].map((k) => [
            k,
            url.searchParams.getAll(k),
          ]),
        ),
        body: chunks.length ? Buffer.concat(chunks).toString("base64") : null,
        isBase64Encoded: true,
        requestContext: { identity: { sourceIp: clientIp } },
      },
      {},
    )) as {
      statusCode: number;
      headers: Record<string, string>;
      multiValueHeaders?: Record<string, string[]>;
      body: string;
      isBase64Encoded: boolean;
    };
    if (requestEffects.getStore()?.dispatch) await dispatchPendingJobs();
    const responseHeaders = new Headers(result.headers);
    for (const [name, values] of Object.entries(
      result.multiValueHeaders ?? {},
    )) {
      responseHeaders.delete(name);
      for (const value of values) responseHeaders.append(name, value);
    }
    responseHeaders.set("Cache-Control", "no-store");
    return new Response(
      [204, 304].includes(result.statusCode)
        ? null
        : Buffer.from(result.body, result.isBase64Encoded ? "base64" : "utf8"),
      { status: result.statusCode, headers: responseHeaders },
    );
  });
}

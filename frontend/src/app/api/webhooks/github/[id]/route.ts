import { NextRequest, NextResponse } from "next/server";
// GitHub cannot supply a browser Origin. The backend verifies the HMAC over the
// exact received bytes before accepting an event. No session cookie is forwarded.
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!/^c[a-z0-9]+$/.test(id))
    return NextResponse.json({ message: "Not found" }, { status: 404 });
  const signature = request.headers.get("x-hub-signature-256");
  if (!signature || !/^sha256=[a-f0-9]{64}$/.test(signature))
    return NextResponse.json({ message: "Invalid signature" }, { status: 401 });
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  const reader = request.body?.getReader();
  if (reader)
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > 1_048_576) {
        await reader.cancel();
        return NextResponse.json(
          { message: "Payload too large" },
          { status: 413 },
        );
      }
      chunks.push(chunk.value);
    }
  const api = (
    process.env.API_INTERNAL_URL ??
    (process.env.HOSTING_MODE === "serverless" && process.env.APP_ORIGIN
      ? `${process.env.APP_ORIGIN}/_api/api/v1`
      : "http://localhost:3000/api/v1")
  ).replace(/\/api\/v1\/?$/, "");
  try {
    const upstream = await fetch(`${api}/integrations/github/${id}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Hub-Signature-256": signature,
        "X-GitHub-Event": request.headers.get("x-github-event") ?? "",
        "X-GitHub-Delivery": request.headers.get("x-github-delivery") ?? "",
      },
      body: Buffer.concat(chunks),
      redirect: "error",
      signal: AbortSignal.timeout(
        process.env.HOSTING_MODE === "serverless" ? 25_000 : 10_000,
      ),
    });
    return NextResponse.json(await upstream.json(), {
      status: upstream.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json(
      { message: "Webhook temporarily unavailable" },
      { status: 503 },
    );
  }
}

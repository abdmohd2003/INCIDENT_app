import { productionOnly } from "../lib/production.mjs";
// The scheduler does no database work: it wakes one bounded background invocation.
// This keeps long AI calls and cleanup outside the scheduler's 30-second limit.
export default async function handler(_request, context) {
  productionOnly(context);
  const origin = process.env.APP_ORIGIN,
    secret = process.env.SERVERLESS_JOBS_SECRET;
  if (!origin || !secret || secret.length < 32)
    throw new Error("Job dispatch is not configured");
  const response = await fetch(
    new URL("/.netlify/functions/process-jobs?maintenance=true", origin),
    {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
      headers: { Authorization: `Bearer ${secret}` },
    },
  );
  await response.body?.cancel();
  if (!response.ok) throw new Error("Scheduled recovery was not accepted");
}
export const config = { schedule: "*/30 * * * *" };

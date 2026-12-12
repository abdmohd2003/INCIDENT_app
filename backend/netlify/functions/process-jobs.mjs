import { productionOnly } from "../lib/production.mjs";
import {
  validJobSecret,
  drainJobs,
  dispatchPendingJobs,
} from "../../dist/serverless/jobs.js";
import { maintenance } from "../../dist/serverless/maintenance.js";

export default async function handler(request, context) {
  productionOnly(context);
  if (
    request.method !== "POST" ||
    !validJobSecret(request.headers.get("authorization"))
  )
    return;
  if (new URL(request.url).searchParams.get("maintenance") === "true")
    await maintenance();
  await drainJobs();
  await dispatchPendingJobs();
}
export const config = { background: true };

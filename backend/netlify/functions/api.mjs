import { productionOnly } from "../lib/production.mjs";
import { api } from "../../dist/serverless/http.js";

export default async function handler(request, context) {
  productionOnly(context);
  return api(request, context.ip);
}

export const config = { path: "/_api/*" };

import { z } from "zod";

// Kept separate from API configuration so maintenance jobs need only database credentials.
const settings = z
  .object({
    DB_POOL_MAX: z.coerce
      .number()
      .int()
      .min(1)
      .max(40)
      .default(process.env.HOSTING_MODE === "serverless" ? 1 : 3),
    DB_POOL_IDLE_TIMEOUT_MS: z.coerce
      .number()
      .int()
      .min(1000)
      .max(60_000)
      .default(process.env.HOSTING_MODE === "serverless" ? 1000 : 10_000),
  })
  .parse(process.env);

export const databasePoolOptions = {
  max: settings.DB_POOL_MAX,
  idleTimeoutMillis: settings.DB_POOL_IDLE_TIMEOUT_MS,
  connectionTimeoutMillis:
    process.env.HOSTING_MODE === "serverless" ? 10_000 : 3000,
  query_timeout: 5000,
};

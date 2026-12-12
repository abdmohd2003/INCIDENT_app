import "dotenv/config";

import { z } from "zod";
import { isPinnedOpenRouterModel } from "../ai/openrouter.js";

const optionalEnvironmentString = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().trim().min(1).optional(),
);

const envSchema = z.object({
  HOSTING_MODE: z.enum(["docker", "serverless"]).default("docker"),
  APP_ORIGIN: z.string().url().optional(),
  UPSTASH_REDIS_REST_URL: z.string().url().optional(),
  UPSTASH_REDIS_REST_TOKEN: optionalEnvironmentString,
  SERVERLESS_JOBS_SECRET: optionalEnvironmentString,
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3000),
  DATABASE_URL: z.string().url(),
  API_PROXY_SECRET: optionalEnvironmentString,
  DEMO_MODE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  REGISTRATION_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  SESSION_TTL_SECONDS: z.coerce
    .number()
    .int()
    .min(60)
    .max(86_400)
    .default(3600),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  REDIS_PREFIX: z.string().trim().min(1).default("incident"),
  CORS_ORIGINS: z.string().optional(),
  FRONTEND_URL: z.string().optional(),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  METRICS_TOKEN: z.string().optional(),
  SENTRY_DSN: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z.string().url().optional(),
  ),
  SENTRY_ENVIRONMENT: z.string().trim().min(1).optional(),
  RATE_LIMIT_POINTS: z.coerce.number().int().positive().default(120),
  RATE_LIMIT_DURATION: z.coerce.number().int().positive().default(60),
  LOGIN_RATE_LIMIT_POINTS: z.coerce.number().int().positive().default(5),
  LOGIN_RATE_LIMIT_DURATION: z.coerce.number().int().positive().default(60),
  LOGIN_RATE_LIMIT_BLOCK_DURATION: z.coerce
    .number()
    .int()
    .positive()
    .default(900),
  QUEUE_JOB_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(3),
  QUEUE_BACKOFF_MS: z.coerce.number().int().min(100).default(2000),
  QUEUE_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(100).default(5),
  QUEUE_WORKER_REQUIRED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  QUEUE_HISTORY_COUNT: z.coerce.number().int().min(1).max(5000).default(100),
  SOCKET_SESSION_RECHECK_MS: z.coerce
    .number()
    .int()
    .min(250)
    .max(60_000)
    .default(15_000),
  SOCKET_MAX_CONNECTIONS: z.coerce.number().int().min(1).max(1000).default(100),
  AI_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  AI_PROVIDER: z.enum(["mock", "groq", "openrouter"]).default("mock"),
  GROQ_API_KEY: optionalEnvironmentString,
  OPENROUTER_API_KEY: optionalEnvironmentString,
  OPENROUTER_MAX_PROMPT_PRICE: z.coerce
    .number()
    .finite()
    .min(0)
    .max(1000)
    .default(0),
  OPENROUTER_MAX_COMPLETION_PRICE: z.coerce
    .number()
    .finite()
    .min(0)
    .max(1000)
    .default(0),
  OPENROUTER_REASONING_EFFORT: z.preprocess(
    (value) => (value === "" ? undefined : value),
    z
      .enum(["none", "minimal", "low", "medium", "high", "xhigh", "max"])
      .optional(),
  ),
  AI_MODEL: z.string().trim().min(1).default("openai/gpt-oss-120b"),
  AI_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(30_000),
  AI_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(5).default(1),
  AI_RATE_LIMIT_POINTS: z.coerce.number().int().min(1).max(60).default(10),
  AI_DAILY_GENERATIONS: z.coerce.number().int().min(1).max(10000).default(20),
  AI_GLOBAL_DAILY_GENERATIONS: z.coerce
    .number()
    .int()
    .min(1)
    .max(10000)
    .default(20),
  AI_RESULT_RETENTION_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  AI_MOCK_SCENARIO: z
    .enum(["success", "timeout", "rate_limit", "invalid_output", "unavailable"])
    .default("success"),
  AI_MOCK_DELAY_MS: z.coerce.number().int().min(0).max(10_000).default(600),
  NOTIFICATION_EMAIL_ENABLED: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  SMTP_HOST: optionalEnvironmentString,
  SMTP_PORT: z.coerce.number().int().min(1).max(65_535).default(587),
  SMTP_SECURE: z
    .enum(["true", "false"])
    .default("false")
    .transform((value) => value === "true"),
  SMTP_USER: optionalEnvironmentString,
  SMTP_PASS: optionalEnvironmentString,
  SMTP_FROM: optionalEnvironmentString,
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
    .join("; ");
  throw new Error(`Invalid environment configuration: ${issues}`);
}

if (
  parsed.data.AI_ENABLED &&
  parsed.data.AI_PROVIDER === "groq" &&
  !parsed.data.GROQ_API_KEY
) {
  throw new Error(
    "GROQ_API_KEY is required when AI_PROVIDER=groq and AI_ENABLED=true",
  );
}

if (parsed.data.AI_ENABLED && parsed.data.AI_PROVIDER === "openrouter") {
  if (!parsed.data.OPENROUTER_API_KEY)
    throw new Error(
      "OPENROUTER_API_KEY is required when AI_PROVIDER=openrouter and AI_ENABLED=true",
    );
  if (!isPinnedOpenRouterModel(parsed.data.AI_MODEL))
    throw new Error(
      "OpenRouter requires a concrete AI_MODEL ID; automatic routers and online variants are not supported",
    );
}

if (parsed.data.NODE_ENV === "production") {
  if (
    !parsed.data.API_PROXY_SECRET ||
    parsed.data.API_PROXY_SECRET.length < 32
  ) {
    throw new Error(
      "API_PROXY_SECRET must contain at least 32 characters in production",
    );
  }
  if (
    parsed.data.API_PROXY_SECRET.startsWith("replace-with-") ||
    parsed.data.METRICS_TOKEN?.startsWith("replace-with-")
  ) {
    throw new Error(
      "Replace example secrets before running production services",
    );
  }
  if (!parsed.data.CORS_ORIGINS?.trim()) {
    throw new Error("CORS_ORIGINS must be configured in production");
  }
  if (!parsed.data.METRICS_TOKEN || parsed.data.METRICS_TOKEN.length < 24) {
    throw new Error(
      "METRICS_TOKEN must contain at least 24 characters in production",
    );
  }
}

if (parsed.data.NOTIFICATION_EMAIL_ENABLED) {
  if (parsed.data.DEMO_MODE) {
    throw new Error("Email delivery must be disabled in public demo mode");
  }
  if (
    !parsed.data.SMTP_HOST ||
    !parsed.data.SMTP_USER ||
    !parsed.data.SMTP_PASS
  ) {
    throw new Error(
      `SMTP_HOST, SMTP_USER, and SMTP_PASS are required when email delivery is enabled`,
    );
  }
}

if (parsed.data.HOSTING_MODE === "serverless") {
  const v = parsed.data;
  if (v.NODE_ENV === "development")
    throw new Error(
      "Set NODE_ENV=production for hosted functions, or NODE_ENV=test for isolated local tests.",
    );
  if (
    !v.APP_ORIGIN ||
    !v.UPSTASH_REDIS_REST_URL ||
    !v.UPSTASH_REDIS_REST_TOKEN ||
    !v.SERVERLESS_JOBS_SECRET ||
    v.SERVERLESS_JOBS_SECRET.length < 32
  )
    throw new Error(
      "Serverless hosting requires APP_ORIGIN, Upstash REST credentials and SERVERLESS_JOBS_SECRET (32+ characters).",
    );
  if (v.SERVERLESS_JOBS_SECRET.startsWith("replace-with-"))
    throw new Error(
      "Replace SERVERLESS_JOBS_SECRET before running hosted functions.",
    );
  if (
    v.NODE_ENV === "production" &&
    [v.APP_ORIGIN, v.UPSTASH_REDIS_REST_URL].some(
      (value) => !value.startsWith("https://"),
    )
  )
    throw new Error(
      "Serverless production origins and Redis REST endpoints must use HTTPS.",
    );
  if (v.DEMO_MODE || v.AI_WORKER_CONCURRENCY !== 1)
    throw new Error(
      "Serverless hosting requires product mode and one AI job at a time.",
    );
  if (
    v.AI_ENABLED &&
    v.AI_PROVIDER !== "mock" &&
    v.AI_PROVIDER !== "openrouter"
  )
    throw new Error(
      "The no-card profile supports mock AI or free-only OpenRouter routing.",
    );
  if (
    v.AI_PROVIDER === "openrouter" &&
    (v.OPENROUTER_MAX_PROMPT_PRICE !== 0 ||
      v.OPENROUTER_MAX_COMPLETION_PRICE !== 0 ||
      !v.AI_MODEL.endsWith(":free"))
  )
    throw new Error(
      "The no-card serverless profile requires a :free model and zero token-price ceilings.",
    );
}

const originSetting =
  parsed.data.CORS_ORIGINS ??
  parsed.data.FRONTEND_URL ??
  "http://localhost:3001";

export const env = {
  ...parsed.data,
  corsOrigins: originSetting
    .split(",")
    .map((origin) => new URL(origin.trim()).origin)
    .filter(Boolean),
  metricsToken: parsed.data.METRICS_TOKEN,
};

export const isAllowedOrigin = (origin: string | undefined) =>
  !origin || env.corsOrigins.includes(origin);

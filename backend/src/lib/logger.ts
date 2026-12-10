import pino from "pino";

import { env } from "../config/env.js";

export const logger = pino({
  level: env.LOG_LEVEL,
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "headers.authorization",
      "headers.cookie",
      "req.headers.x-proxy-secret",
      "headers.x-proxy-secret",
      "password",
      "passwordHash",
      "token",
    ],
    censor: "[REDACTED]",
  },
  base: {
    service: "incident-api",
    environment: env.NODE_ENV,
  },
});

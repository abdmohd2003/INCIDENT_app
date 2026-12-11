import { env } from "../config/env.js";
type SentryClient = typeof import("@sentry/node");
let client: SentryClient | undefined;

if (env.SENTRY_DSN) {
  client = await import("@sentry/node");
  client.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request?.headers) {
        for (const name of Object.keys(event.request.headers)) {
          if (["authorization", "cookie", "x-proxy-secret"].includes(name.toLowerCase())) delete event.request.headers[name];
        }
      }
      if (event.request) {
        delete event.request.cookies;
        delete event.request.data; // Passwords, invitation tokens and issue text stay out of diagnostics.
      }
      return event;
    },
  });
}

// Avoid loading the monitoring SDK and its integrations when monitoring is disabled.
export const Sentry = {
  captureException(error: unknown, context?: Parameters<SentryClient["captureException"]>[1]) {
    return client?.captureException(error, context);
  },
};

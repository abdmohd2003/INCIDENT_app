import * as Sentry from "@sentry/node";

import { env } from "../config/env.js";

if (env.SENTRY_DSN) {
  Sentry.init({
    dsn: env.SENTRY_DSN,
    environment: env.SENTRY_ENVIRONMENT ?? env.NODE_ENV,
    tracesSampleRate: 0,
    beforeSend(event) {
      if (event.request?.headers) {
        for (const name of Object.keys(event.request.headers)) {
          if (["authorization", "cookie", "x-proxy-secret"].includes(name.toLowerCase())) delete event.request.headers[name];
        }
      }
      if (event.request) delete event.request.cookies;
      return event;
    },
  });
}

export { Sentry };

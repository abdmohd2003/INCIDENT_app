# Incident Management API

The active entry point is `src/server.ts`. Bun/Express serves HTTP and Socket.IO; PostgreSQL/Prisma stores the response and hashed sessions; Redis/BullMQ supports rate limits, single-use realtime tickets, and optional notification jobs.

## Local development

Use Bun 1.3.14, PostgreSQL, and Redis. Copy `.env.example` to `.env` if there is no existing environment file. Use a **new database for the fictional demo**, set `DEMO_MODE=true`, and keep email disabled. Choose the correct local Redis port.

```sh
bun install --frozen-lockfile
bunx prisma generate
bunx prisma migrate deploy
bun run seed:demo
bun run dev
```

An optional worker runs with `bun run dev:worker`. The frontend proxies HTTP using the same `API_PROXY_SECRET` as the API. `CORS_ORIGINS` must allow the browser's exact origin for realtime. The seed refuses databases containing unrelated users or incidents and does not delete them.

In a normal non-demo workspace, set `DEMO_MODE=false`; existing accounts can sign in. Registration is disabled unless explicitly enabled. The public demo never grants administrative or responder access. Development UI role previews do not change server permissions.

## Production

Use the root production Compose overlay. API requests require `API_PROXY_SECRET` in `X-Proxy-Secret`; the frontend supplies it server-side. Production requires a random proxy secret of 32+ characters, a metrics token of 24+ characters, and exact CORS origins. `JWT_SECRET` is no longer used. See [deployment](../docs/DEPLOYMENT.md).

- `/health/live`: process liveness.
- `/health/ready`: database, Redis, queue, Socket.IO, and the required worker heartbeat.
- `/metrics`: bearer-protected metrics in production.
- `/api/v1/auth/demo`: rate-limited fictional VIEWER session entry, enabled only in demo mode.
- `/api/v1/auth/session`, `/logout`, `/realtime-ticket`: session lifecycle; persistent credentials are never exposed to browser JavaScript by the frontend.

## Integration verification

Prepare a local disposable database named `incident_test` and Redis. The following are **test-only credentials**, not a production setup:

```sh
DATABASE_URL=postgresql://incident:incident-test@localhost:5432/incident_test bunx prisma migrate deploy
NODE_ENV=test \
DEMO_MODE=true \
DATABASE_URL=postgresql://incident:incident-test@localhost:5432/incident_test \
REDIS_URL=redis://localhost:6379 \
REDIS_PREFIX=incident_test_local \
NOTIFICATION_EMAIL_ENABLED=false \
LOG_LEVEL=silent \
RUN_INTEGRATION_TESTS=true \
bun run test
```

Tests require a local host, a database name ending in `_test`, and a test Redis namespace. Without the explicit integration flag, the suite is skipped. It covers permissions, dedicated fixture protection, chronological/idempotent seeds, session revocation and expiry, per-session receipts, single-use tickets, and socket logout/expiry. CI provisions PostgreSQL 17 and Redis 7 for these tests.

Incident explanations are disabled by default. Enable `AI_ENABLED=true`, use `AI_PROVIDER=mock` for zero-network testing, and start the separate processor with `bun run dev:ai-worker`. See [AI local testing](../docs/AI_LOCAL_TESTING.md) for the full Compose setup, failure scenarios, mock/live configuration, and integration/browser verification.

```sh
bun run typecheck
bun run build
bun audit
```

Email delivery remains best-effort after assignment commits. Retries and stable job IDs are implemented, but a transactional outbox and provider idempotency are future work. Do not use the public demo to send email.

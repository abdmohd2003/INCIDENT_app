# Tracelorn

[![Verify application](https://github.com/abdmohd2003/INCIDENT_app/actions/workflows/ci.yml/badge.svg?branch=codex%2Frecruiter-demo)](https://github.com/abdmohd2003/INCIDENT_app/actions/workflows/ci.yml)

A workspace for tracking operational issues, ownership, investigation, recovery, and response decisions. Use one private workspace for an internal team or separate workspaces for independent organizations. Start with the [product and OpenRouter setup](docs/PRODUCT_SETUP.md).

For hosting without a payment card or VPS, follow the [Netlify + Neon + Upstash setup](docs/DEPLOY_FREE.md). It uses durable background jobs, free-only OpenRouter routing and minute-by-minute change checks; the Docker profile remains available.

The public demo uses fictional data and one-click VIEWER access. Visitors can explore the dashboard, search incidents, follow a resolved checkout outage, read comments and timeline events, inspect team roles, and manage their own notification read states. Incident data is read-only, registration is disabled, and demo mode cannot send email.

![Incident workspace with a guided scenario and operational dashboard](docs/screenshots/dashboard.png)

[Landing page](docs/screenshots/landing.png) · [Mobile view](docs/screenshots/mobile-landing.png) · [Implementation status](docs/IMPLEMENTATION_STATUS.md) · [Deployment guide](docs/DEPLOYMENT.md)

## What is implemented

- Issue creation, editing, assignment, forward status transitions, and audited reopening for authorized workspace users.
- Comments and issue timeline entries written with their parent operation in database transactions.
- Conditional status/reopen updates reject competing changes without duplicating audit events; assignment requires an eligible responder.
- Search, filters, sorting, pagination, dashboard statistics, and a guided fictional response.
- Socket.IO update signals, cache invalidation, reconnect refetching, and visible connection state.
- Server-enforced ADMIN/RESPONDER/VIEWER permissions.
- Opaque, revocable database sessions; HttpOnly browser cookies; same-origin mutation checks; single-use realtime tickets.
- Paginated notifications with session-private read receipts and a team directory.
- Optional BullMQ/SMTP assignment delivery, retries, worker heartbeat, health checks, redacted logs, Prometheus metrics, and optional Sentry.
- Optional “Explain this issue” panel with a dedicated AI queue/worker, cited source excerpts, saved results, stale-data detection, deterministic mocks, Groq and OpenRouter adapters, and privacy/price routing controls.
- Private organization workspaces, membership roles, single-use invitations and session switching, with scoped data, realtime broadcasts and AI budgets. A single team uses one workspace; separate organizations use separate workspaces.
- Real database/WebSocket integration tests, a desktop/mobile browser journey, production containers, and GitHub CI.

## Architecture

```mermaid
flowchart LR
    Browser -->|same-origin HTTP, HttpOnly cookie| Next[Next.js interface and API proxy]
    Next -->|server credential and session| API[Bun / Express]
    API --> DB[(PostgreSQL)]
    Browser -->|single-use ticket| Socket[Socket.IO on the API]
    API --> Queue[(Redis / BullMQ)]
    Queue --> Worker[Optional notification worker]
    Worker -->|disabled in public demo| SMTP[SMTP]
    Queue --> AIWorker[AI explanation worker]
    AIWorker -->|mock or hosted API| AI[Groq or OpenRouter]
    AIWorker -->|saved explanations| DB
```

The browser never receives the persistent API bearer credential. The Next.js proxy keeps it in an HttpOnly cookie and forwards it server-to-server. PostgreSQL stores only its hash. HTTP requests check current session expiry and user role; logout revokes the session and disconnects its sockets. Realtime tickets expire after 30 seconds and can be consumed once.

Realtime events are invalidation hints: the API remains canonical, and reconnecting browsers refetch. Assignment email is currently best-effort after the database transaction; it does not yet have a transactional outbox. See [architecture decisions and limits](docs/ARCHITECTURE.md).

## Run the complete demo locally

For the writable product with private workspaces and OpenRouter, follow [product setup](docs/PRODUCT_SETUP.md). Use a separate database and Compose project from the demo. Product mode creates empty workspaces and does not seed fictional records. The interface uses **Issue**; existing API paths stay compatible.

Requires Docker Desktop/Engine with Compose. Use a separate Compose project so the fictional demo has its own volumes.

```sh
cp .env.example .env
```

If `.env` already exists, preserve it and add the new settings manually. Set random values for `POSTGRES_PASSWORD`, `API_PROXY_SECRET` (32+ characters), and `METRICS_TOKEN` (24+ characters). `openssl rand -hex 32` can generate a suitable value; generate a different value for each secret. Keep the database password URL-safe. Example proxy/metrics placeholders are rejected by production services.

Keep `DEMO_MODE=true`, `REGISTRATION_ENABLED=false`, and `NOTIFICATION_EMAIL_ENABLED=false`. An older setup using `JWT_SECRET` must switch to `API_PROXY_SECRET`; old browser tokens are intentionally invalidated.

Start the production images on localhost:

```sh
docker compose -p incident-demo -f docker-compose.yml -f docker-compose.production.yml up --build -d --wait
```

Open [http://localhost:3001](http://localhost:3001) and choose **Explore demo**. No credentials are needed. The API is on [http://localhost:3000](http://localhost:3000), but application API routes require the internal proxy credential. Liveness and readiness are available at `/health/live` and `/health/ready`.

Startup waits for PostgreSQL and Redis, applies migrations without resetting the database, prepares the fictional fixtures, starts the worker/API, and then serves the frontend. Seeding refuses a database with unrelated users or incidents; it never clears an existing database to make room.

For the development frontend instead:

```sh
docker compose -p incident-demo up --build
```

Service state and logs:

```sh
docker compose -p incident-demo ps -a
docker compose -p incident-demo logs -f api worker frontend
```

Stop while preserving data:

```sh
docker compose -p incident-demo down
```

Database and Redis ports bind only to loopback. Do not delete volumes from a workspace whose data you need. If a previous project already occupies the default ports, change the host ports and matching public URLs in `.env` and rebuild.

## Development without Docker

Use Bun 1.3.14 (see `.bun-version`). See [backend setup](backend/README.md) for PostgreSQL, Redis, migrations, and demo seeding. Start the API/worker from `backend`, then run `bun install` and `bun run dev` in `frontend` using its environment example.

The browser's HTTP calls always use `/api/v1` on the frontend. `API_INTERNAL_URL` and `API_PROXY_SECRET` are server-only. `NEXT_PUBLIC_SOCKET_URL` is a browser-visible build-time value. Production uses the standalone Next.js image; local development uses the normal Next.js dev server.

## Verification

To enable and test incident explanations locally without an API key, see [AI local testing](docs/AI_LOCAL_TESTING.md). The AI Compose overlay defaults to mocks and does not deploy publicly.

Frontend:

```sh
cd frontend
bun install --frozen-lockfile
bun test tests
bun run typecheck
bun run lint --max-warnings=0
bun run build
bun audit --audit-level=high
```

Backend integration tests require a disposable local database whose name ends with `_test`, `NODE_ENV=test`, `DEMO_MODE=true`, an `incident_test` Redis namespace, and `RUN_INTEGRATION_TESTS=true`. They refuse other database targets. See [backend verification commands](backend/README.md).

The [browser smoke suite](scripts/browser_smoke.py) exercises one-click entry, session/CSRF boundaries, read-only permissions, realtime connection, guided response, private inbox state, reloads, search, logout, deep links, mobile navigation, and recovery pages:

```sh
python3 -m venv /tmp/incident-browser-venv
/tmp/incident-browser-venv/bin/pip install -r scripts/requirements-browser.txt
/tmp/incident-browser-venv/bin/python -m playwright install chromium
/tmp/incident-browser-venv/bin/python scripts/browser_smoke.py --base-url http://localhost:3001
```

Run it only against a dedicated fictional demo. CI also runs this journey against the complete production Docker stack.

## Public hosting

For a small VM managed by self-hosted Dokploy, see the [Dokploy resource profile and guide](docs/DOKPLOY.md). It uses prebuilt images, private databases, optional workers, one HTTPS origin, and a 1,792 MiB combined steady-service memory ceiling with AI. It does not deploy the app.

The repository contains a production Compose overlay and an optional Caddy HTTPS ingress. Public release needs a host, domain/DNS, independent secrets, durable storage, backups, and monitoring. No public deployment URL is claimed until that release is actually performed. Follow [the deployment guide](docs/DEPLOYMENT.md).

Current boundaries: one API instance, no paging service, billing, SSO, self-service account recovery or email verification for unrestricted signup, and no exactly-once email guarantee. Private workspaces have application-enforced isolation and scoped roles; a controlled invitation-only rollout is the supported starting point. Actual host capacity, backups/restoration and live-model quality must be verified before a public production launch. Earlier demo-specific plans remain in [the roadmap](docs/RECRUITER_DEMO_PLAN.md).

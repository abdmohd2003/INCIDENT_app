# Dokploy on a small cloud VM

For free hosting without a payment card or VPS, use [the Netlify + Neon + Upstash guide](DEPLOY_FREE.md). This document covers the Docker/server profile.

For the real, invitation-only product with OpenRouter, follow the complete [product deployment walkthrough](DEPLOY_PRODUCT.md) and use [`docker/product.production.env.example`](../docker/product.production.env.example). The original public-demo settings below describe a separate fictional installation.

This targets **free, self-hosted Dokploy on your own server**, not a free managed Dokploy server. Use at least **4 GB RAM, 2 vCPUs, and 30 GB disk** for the complete installation. An eligible Oracle Always Free VM is one possible host; capacity, idle reclamation, and provider quotas still apply. The profile does not promise uptime or arbitrary traffic capacity. Nothing here has been deployed publicly or published to a registry.

## Runtime profile

Use **only `docker-compose.dokploy.yml`** in Dokploy's Docker Compose mode. It is standalone; do not merge it with the generic local, production, AI-local, or Caddy files.

This guide's default configuration is the public demo. For the writable product and separate customer organizations, follow [product setup](PRODUCT_SETUP.md): use `DEMO_MODE=false`, a new database/project, invitation-only registration for a controlled rollout, and OpenRouter settings on both backend services. The same resource profile applies; no extra tenant-management container is required.

| Service | Memory ceiling | CPU ceiling |
| --- | ---: | ---: |
| PostgreSQL | 512 MiB | 0.50 |
| Redis | 256 MiB | 0.25 |
| API | 384 MiB | 0.75 |
| Frontend | 384 MiB | 0.75 |
| AI worker (`ai` profile) | 256 MiB | 0.50 |
| Preparation (exits before app startup) | 512 MiB | 0.75 |
| Optional email worker (`email` profile) | 192 MiB | 0.25 |

The five steady services with AI have a combined **1,792 MiB memory ceiling**. These are ceilings, not measured consumption or reservations. CPU ceilings may be overcommitted; the machine still supplies only its actual capacity. Dokploy, its own databases/proxy, the OS, backups, and image storage need additional resources. A 2 GB machine is not the supported target for the full installation.

Every container has CPU/memory/process limits. Logs rotate at 5 MB with two files each. Post-start health checks run every 30 seconds, with faster startup checks. PostgreSQL has 40 connections and 64 MB shared buffers. Redis uses a 96 MB dataset ceiling, AOF persistence, and `noeviction`, leaving memory headroom for persistence and buffers. Reaching that Redis ceiling rejects writes instead of silently removing queues or rate-limit state.

## Application optimizations

- API database pools default to three connections and release idle connections after ten seconds. This profile gives the AI worker two connections and preparation one.
- Dashboard SQL aggregates counts, average resolution duration, and daily counts in the database. Five aggregate/bounded operations replace nine operations that included loading unbounded incident histories into API arrays.
- Demo isolation uses one `EXISTS` query instead of two counts per authenticated request. It is deliberately not cached, so unrelated data is rejected immediately.
- Socket.IO batches periodic checks by distinct sessions instead of creating a database timer per tab. Exact expiry and immediate current-instance logout remain. The default connection ceiling is 100, and incoming messages are limited to 16 KiB. Continue using one API instance.
- Disabled notification delivery creates no queue connection or job-count polling. Its idle worker is omitted from the public-demo profile.
- Completed/failed queue history has a 100-entry count ceiling in addition to age limits. Saved AI explanations remain in PostgreSQL independently of queue history.
- AI has one worker slot, two submissions per minute, and twenty generation reservations per 24-hour window starting with its first reservation. Duplicate pending requests do not consume another reservation; valid cached results bypass generation budgets. Transient retries can make two provider attempts per job, so this is not a token-spending or twenty-call guarantee. Groq's quotas still apply.
- A small hourly API task removes expired sessions/receipts and terminal AI results older than seven days. Pending work and original incident records are preserved. Cache retention can require later regeneration.
- Explanation polling slows after ten seconds. Ready results do not continuously poll.
- The optional Sentry SDK is loaded only when a DSN is supplied.
- Next.js uses one prerender worker and Webpack memory optimizations, keeping type checks enabled. Runtime entry preloading is disabled; the first visit to a page may do slightly more work.
- Preparation applies migrations and seeds only an empty fictional database. Later deployments preserve fixture timestamps and AI cache fingerprints. Use `seed:demo` only when intentionally refreshing fixtures; partial datasets require explicit repair.

## Images: build away from the VM

The hosting file has **no `build:` directives**. The manual GitHub workflow **Build Dokploy release images** builds and publishes:

```text
ghcr.io/OWNER/REPOSITORY-backend:COMMIT_SHA
ghcr.io/OWNER/REPOSITORY-maintenance:COMMIT_SHA
ghcr.io/OWNER/REPOSITORY-frontend:COMMIT_SHA
```

Names are lowercased. All images target AMD64 and ARM64 with the same commit tag. The backend image is shared by API/workers; migration tooling lives in the one-shot maintenance image. The workflow uses build caches, runs only when manually dispatched, and contains no deployment step. Dispatch it only after the changes are reviewed, committed/pushed, and normal application verification passes. It has not been dispatched for this optimization.

Make the packages public for anonymous pulls or configure GHCR credentials in Dokploy. Registry/build quotas are separate from Dokploy. Keep a known-good set of image references for rollback and pin all three to the same release or their immutable digests. Database migrations need their own recovery plan.

The generic frontend image has an empty socket override and uses the browser origin. It can be reused for another domain without rebuilding. Runtime secrets are never build arguments or `NEXT_PUBLIC_` values.

## Configure Dokploy when deployment is authorized

1. Create a Docker Compose service sourced from the repository and select `docker-compose.dokploy.yml`. Use **Compose**, not Docker Stack: startup requires dependency health and successful one-shot preparation.
2. Copy [`docker/dokploy.env.example`](../docker/dokploy.env.example) into the Environment editor. Set the three published image references. Replace database/proxy/metrics placeholders with independent random values; keep the database password URL-safe. Do not reuse the local verification file or credentials.
3. Set `APP_HOST` to the hostname without a scheme and `APP_ORIGIN` to its exact HTTPS origin. Configure DNS and a valid certificate. Dokploy's generated HTTP-only preview hostname does not support this app's production Secure-cookie flow.
4. Keep `DEMO_MODE=true` and `NOTIFICATION_EMAIL_ENABLED=false`. Registration stays disabled in the profile. Do not enable the `email` profile for the public demo.
5. For live AI set `COMPOSE_PROFILES=ai` and `AI_ENABLED=true`. Choose Groq with `AI_PROVIDER=groq`, `GROQ_API_KEY`, and `AI_MODEL=openai/gpt-oss-120b`, or follow the OpenRouter key/model/price setup in [product setup](PRODUCT_SETUP.md). Keys go to backend services only. Use `AI_PROVIDER=mock` for a clearly labelled sample preview. To omit AI, set `AI_ENABLED=false` and clear `COMPOSE_PROFILES` together.
6. Keep `DOKPLOY_NETWORK=dokploy-network`, or set the real ingress network name. Only API/frontend join it. PostgreSQL, Redis, preparation, and workers use a project-specific application network without published host ports. That network permits outbound connections needed for hosted AI.
7. The file supplies manual Traefik labels. Do not add duplicate routes in Dokploy's Domains tab. Its `web`/`websecure` entrypoints and `letsencrypt` resolver must exist; adjust the two resolver labels if your resolver name differs.
8. Keep a stable Compose service/project identity so named volumes survive releases. Update image references before each approved release. Keep automatic Git-triggered deployment disabled until that release process is established.

One HTTPS hostname serves the app: normal requests reach Next.js and its authenticated internal API proxy; `/socket.io` reaches the authenticated websocket endpoint at higher priority. No service claims host port 3000, leaving Dokploy's dashboard port available. Dokploy's existing Traefik supplies ingress, so no extra Caddy container is required.

Internal API, database, and Redis addresses use project-specific aliases on the application network. This avoids ambiguous DNS resolution when other Dokploy projects share the ingress network and reuse generic service names. Do not replace these private aliases with generic shared-network names.

Configure and verify off-host database backups and volume recovery before a public release. Persistent volumes alone are not backups. Preserve volumes and known-good release images. Dokploy and OS maintenance remain operator responsibilities.

## Local verification without deployment

Static checks need Docker Compose, but no running daemon:

```sh
python3 scripts/check_dokploy.py
```

This checks repository invariants with synthetic settings. It does not validate your real secrets, server capacity, DNS, certificates, or Groq account.

The separate `docker-compose.dokploy.local.yml` adds source builds, loopback test ports, and a local Traefik ingress. It never installs Dokploy or connects to an account. **Do not include that overlay in public hosting**: its test ports and Docker socket mount are for local validation only.

Create `/tmp/tracelorn-dokploy-check/compose.env` with independent local secrets (`POSTGRES_PASSWORD`, `API_PROXY_SECRET`, `METRICS_TOKEN`), chmod it to 600, and add:

```dotenv
COMPOSE_PROJECT_NAME=tracelorn-dokploy-check
COMPOSE_PROFILES=ai
BACKEND_IMAGE=tracelorn-dokploy-backend:check
MAINTENANCE_IMAGE=tracelorn-dokploy-maintenance:check
FRONTEND_IMAGE=tracelorn-dokploy-frontend:check
APP_HOST=localhost
APP_ORIGIN=https://localhost:13443
DOKPLOY_NETWORK=tracelorn-dokploy-check-edge
POSTGRES_DB=incident_demo
POSTGRES_USER=incident
REDIS_PREFIX=tracelorn_check
DEMO_MODE=true
NOTIFICATION_EMAIL_ENABLED=false
AI_ENABLED=true
AI_PROVIDER=mock
GROQ_API_KEY=
AI_RATE_LIMIT_POINTS=10
AI_DAILY_GENERATIONS=20
RATE_LIMIT_POINTS=1000
LOGIN_RATE_LIMIT_POINTS=30
LOG_LEVEL=warn
```

Ports 13000, 13443, 15433, and 16380 must be unused. Higher visitor/login limits above are for the browser suite only; memory/CPU ceilings remain unchanged.

```sh
docker network create tracelorn-dokploy-check-edge
AI_PROVIDER=mock GROQ_API_KEY= \
docker compose --env-file /tmp/tracelorn-dokploy-check/compose.env \
  -f docker-compose.dokploy.yml -f docker-compose.dokploy.local.yml \
  up --build -d --wait --wait-timeout 180
```

With Python Playwright/Chromium installed using the root README:

```sh
python scripts/browser_smoke.py --base-url https://localhost:13443 \
  --ignore-https-errors --artifacts /tmp/tracelorn-dokploy-check/browser
python scripts/ai_browser_smoke.py --base-url https://localhost:13443 \
  --ignore-https-errors --artifacts /tmp/tracelorn-dokploy-check/ai-browser
```

The certificate bypass is restricted to localhost. These are functional journeys under limits, not a stress test. Inspect `docker stats --no-stream` for actual consumption and `docker inspect` for configured limits, OOM, and restart state. Rerunning preparation should preserve incident timestamps and cached results.

After the browser journeys, verify preparation preserves existing records and that containers have not exceeded memory or restarted:

```sh
python3 scripts/check_dokploy_runtime.py \
  --env-file /tmp/tracelorn-dokploy-check/compose.env \
  --report /tmp/tracelorn-dokploy-check/runtime.json
```

This runtime check requires the dedicated localhost mock stack. CI runs the same resource-limited profile, both HTTPS browser journeys, and this runtime check. The image-publishing workflow remains a separate manual step.

Stop the isolated local test while keeping its data:

```sh
docker compose --env-file /tmp/tracelorn-dokploy-check/compose.env \
  -f docker-compose.dokploy.yml -f docker-compose.dokploy.local.yml down
```

The existing local demo and AI testing guides still apply to normal development. Live-model quality, full stress testing, and actual Dokploy deployment remain separate validation stages.

References: [Dokploy requirements](https://docs.dokploy.com/docs/core/installation), [Compose](https://docs.dokploy.com/docs/core/docker-compose), [domains/networking](https://docs.dokploy.com/docs/core/docker-compose/domains), [Next.js memory guidance](https://nextjs.org/docs/app/guides/memory-usage).

## Local verification result — 11 December 2026

Forty backend tests and two frontend tests passed, along with both type checks, strict frontend lint, production image builds, schema/migration consistency, profile invariants, the complete HTTPS desktop/mobile journey, and the mock-AI journey. Repeat preparation preserved existing incidents/comments/events and saved explanations. No app container reported an OOM kill or restart. The final snapshot after the journeys measured about 432 MiB across the five app services, plus about 39 MiB for the local test proxy. This excludes the Dokploy control plane and is not a peak-memory measurement or stress test. Remote image publication, an actual Dokploy account/host, real certificate issuance, AMD64 execution, and live Groq quality were not verified in this local ARM64 run.

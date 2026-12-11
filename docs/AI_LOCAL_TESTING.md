# Test “Explain this incident” locally

The interface, API, PostgreSQL, Redis, and AI worker run locally. **Mock mode makes no external AI requests, requires no API key, and downloads no model.** Nothing in these steps deploys publicly.

## Start the existing local demo

Run from the repository root. The current local demo uses `.env.demo.local` and the Compose project `incident-demo-local`; keep both so its existing database volumes are reused.

```sh
docker compose --env-file .env.demo.local -p incident-demo-local \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml \
  up --build -d --wait
```

The AI overlay enables explanations and defaults to `AI_PROVIDER=mock`, `AI_MOCK_SCENARIO=success`. If either variable is already set in your shell or environment file, explicitly set it to these values for mock testing. The API and AI worker must always use matching settings.

Open <http://localhost:3001>, choose **Explore demo**, then open an incident (or choose **Follow the response** on the overview). Click **Explain this incident** above “Impact and context”.

Expected behavior:

1. The panel says **Mock preview** before you generate anything.
2. The button changes to queued/generating, then displays the saved explanation.
3. “What happened”, “Impact”, response developments, and unknowns come from this record. Mock output is deterministic formatting, not a live AI assessment.
4. Evidence links jump to the original description, comment, or timeline event. “View the source excerpts” shows exactly the bounded context used.
5. Reloading shows the saved result without generating it again. The API also deduplicates simultaneous generation requests.
6. Incident changes mark the old result as outdated; **Update explanation** requests a new version. Demo visitors cannot edit incidents to manufacture this state; the integration suite tests it using its isolated test database.

If the panel says explanations are disabled, the API was started without the AI overlay. If the worker is offline, check the `ai-worker` service. The UI rechecks worker availability automatically.

```sh
docker compose --env-file .env.demo.local -p incident-demo-local \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml ps

docker compose --env-file .env.demo.local -p incident-demo-local \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml \
  logs -f api ai-worker
```

Stop the local stack without deleting its data:

```sh
docker compose --env-file .env.demo.local -p incident-demo-local \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml down
```

Do not add `--volumes` if you want to preserve the database.

## Set up a fresh local environment

Requires Docker Desktop/Engine with Compose. If you do not already have a local environment file, copy `.env.example` to `.env.ai.local`; do not overwrite an existing file.

Set these three values in that file to independent random values:

| Variable | What to set |
| --- | --- |
| `POSTGRES_PASSWORD` | A URL-safe random password, for example hex output from `openssl rand -hex 24` |
| `API_PROXY_SECRET` | At least 32 characters; `openssl rand -hex 32` works |
| `METRICS_TOKEN` | At least 24 characters; generate another independent value |

Keep `DEMO_MODE=true`, `REGISTRATION_ENABLED=false`, `NOTIFICATION_EMAIL_ENABLED=false`, `AI_PROVIDER=mock`, and `AI_MOCK_SCENARIO=success`. Leave `GROQ_API_KEY` empty. The AI overlay sets `AI_ENABLED=true` for the API and AI worker.

Use the commands above with `--env-file .env.ai.local` and a new project name such as `-p tracelorn-ai`. Stop any older local stack occupying ports 3000, 3001, 5433, or 6380 first, or configure a separate complete set of ports and matching public URLs. Do not reuse a non-demo database. Startup applies migrations and seeds only the fictional dataset; it refuses unrelated data.

## Exercise failure states without spending anything

Run this from the root, changing the scenario value as needed:

```sh
AI_PROVIDER=mock AI_MOCK_SCENARIO=timeout \
docker compose --env-file .env.demo.local -p incident-demo-local \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml \
  up -d --wait api ai-worker
```

Reload the incident and click **Explain this incident**. Each scenario uses a separate mock model/cache identity, so an earlier successful mock result will not hide the failure.

| `AI_MOCK_SCENARIO` | Expected result |
| --- | --- |
| `success` | Deterministic explanation with evidence links |
| `timeout` | At most two attempts, then a timeout message |
| `rate_limit` | Request-limit message; no automatic retry storm |
| `invalid_output` | Invalid response rejected; no unvalidated result displayed |
| `unavailable` | At most two attempts, then an unavailable message |

Return to normal using the same command with `AI_MOCK_SCENARIO=success`. The timeout scenario simulates the error after the mock delay; it does not need to wait the full live-provider timeout.

To observe queue progress more easily, set `AI_MOCK_DELAY_MS=4000` on the same command. To test worker absence, stop `ai-worker`, wait up to 30 seconds for its heartbeat to expire, then check availability. Start it again with the command above. Saved results remain readable while the worker is offline.

## Automated tests

Use Bun 1.3.14. From `backend`, install dependencies and generate the Prisma client if necessary:

```sh
bun install --frozen-lockfile
bunx prisma generate
bun test tests/explanation.test.ts
```

The unit/adapter suite requires no database, Redis, API key, or network. It checks mock determinism, sparse context, bounds/fingerprints, citation validation, request construction, and simulated HTTP failures. It checks how untrusted evidence is packaged, not whether a real model resists every malicious prompt.

For the full backend suite, first create dedicated local test services (these names and ports must be unused):

```sh
docker run --rm -d --name tracelorn-ai-test-postgres \
  -p 127.0.0.1:15433:5432 \
  -e POSTGRES_DB=incident_ai_test -e POSTGRES_USER=incident \
  -e POSTGRES_PASSWORD=incident-test-only postgres:17-alpine

docker run --rm -d --name tracelorn-ai-test-redis \
  -p 127.0.0.1:16380:6379 redis:7-alpine
```

Wait until `docker exec tracelorn-ai-test-postgres pg_isready -U incident -d incident_ai_test` succeeds. Then run from `backend`:

```sh
DATABASE_URL=postgresql://incident:incident-test-only@127.0.0.1:15433/incident_ai_test \
  bunx prisma migrate deploy

NODE_ENV=test DEMO_MODE=true \
DATABASE_URL=postgresql://incident:incident-test-only@127.0.0.1:15433/incident_ai_test \
REDIS_URL=redis://127.0.0.1:16380 REDIS_PREFIX=incident_test_local \
NOTIFICATION_EMAIL_ENABLED=false LOG_LEVEL=silent \
RUN_INTEGRATION_TESTS=true bun run test
```

`bun run test` isolates test files so their environment settings and Redis connections cannot leak across suites. Integration tests refuse non-local databases, database names without `_test`, and Redis prefixes without `incident_test`. They modify only the dedicated fictional test database. They cover authentication, demo permissions, actual BullMQ execution, caching, concurrent requests, stale comments, interrupted enqueue recovery, bounded retries, explicit retry, worker absence, and generation budgets.

Remove only these disposable test containers afterward:

```sh
docker stop tracelorn-ai-test-postgres tracelorn-ai-test-redis
```

For the browser journey, with the mock-enabled app running, use the existing browser requirements and Chromium setup from the root README, then run:

```sh
python scripts/ai_browser_smoke.py --base-url http://localhost:3001
```

The browser script checks the real UI-to-API-to-worker path, saved output after reload, evidence navigation, cookie/origin protection, mobile overflow, and visible mock labelling. Artifacts default to `/tmp/tracelorn-ai-browser`.

## Optional live-provider testing later

For OpenRouter, private writable workspaces and real-account setup, see [product setup](PRODUCT_SETUP.md). The OpenRouter adapter, key wiring, metadata check and one-request smoke test are implemented. Never put an OpenRouter key in `GROQ_API_KEY`.

Live Groq support is wired but is not validated by the mock tests. Create a free API key in the [Groq console](https://console.groq.com/keys), then edit the **root environment file passed to Compose**, currently `.env.demo.local`:

```dotenv
AI_PROVIDER=groq
GROQ_API_KEY=your-private-key
AI_MODEL=openai/gpt-oss-120b
AI_TIMEOUT_MS=30000
AI_WORKER_CONCURRENCY=1
```

Recreate `api ai-worker` using the same Compose command with `up -d --wait api ai-worker`. Remove any `AI_PROVIDER=mock` shell override. Both services receive matching settings; the frontend receives no key. Do not put the key in a frontend env file, a `NEXT_PUBLIC_` variable, logs, screenshots, Git, or chat.

For non-container development, put matching values plus `AI_ENABLED=true` in `backend/.env`, apply migrations, run `bun run dev` and `bun run dev:ai-worker` in separate backend terminals, and start the frontend using its existing local setup. Keep its proxy secret consistent with the backend.

Review live output against representative fictional incidents before claiming AI quality. Strict JSON and valid evidence IDs do not establish factual correctness. No vector database or model training is needed for this first feature.

## Boundaries

- Explanations never modify incident fields, comments, ownership, status, or the timeline.
- There are at most two automatic attempts for transient provider failures; quota, configuration, and invalid-output failures require explicit retry.
- Completed results survive worker/API restarts in PostgreSQL. Jobs and pending context use Redis/BullMQ. Duplicate jobs use a stable explanation ID; a completed database result prevents another provider call on redelivery.
- A crash after a provider responds but before the database commit can still cause a repeated provider call. There is no exactly-once external inference guarantee.
- Context includes bounded excerpts: up to 10 recently updated comments and 15 recent events, at most 1,200 characters per excerpt and 8,000 evidence characters total. Truncation is disclosed. Structured user records, emails, and credentials are excluded, but incident text itself may contain sensitive material; use fictional data for tests.
- A shared generation budget defaults to 10 submissions per minute, with a separate visitor/session budget. Provider token limits can be reached sooner. Explicit retries also consume budget; ready cached results do not.
- A separate allowance defaults to twenty generation reservations per 24-hour window starting with the first reservation. Pending duplicates and ready cached results do not consume another reservation. Completed/failed results older than seven days are cleaned up hourly; pending jobs and original incidents are preserved. Local-only experiments can adjust `AI_DAILY_GENERATIONS` and `AI_RESULT_RETENTION_DAYS` in the root Compose environment file.
- Database/Redis uptime, resource limits, long-duration worker recovery, live-model quality, and stress testing are separate validation stages. No public deployment is performed by these instructions.

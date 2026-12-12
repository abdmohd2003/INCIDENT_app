# Free hosting profile validation — 12 December 2026

Implemented the Netlify/Neon/Upstash profile described in [DEPLOY_FREE.md](DEPLOY_FREE.md). During validation, no deployment, GitHub push, live AI inference, SMTP delivery or external database provisioning was performed.

## Changes

- Node 22 API and authenticated background functions with an explicit `/_api/*` route. Browser mutations still pass through the existing cookie/origin-protected Next.js proxy.
- PostgreSQL-backed AI/email jobs, transactional AI admission budgets, bounded attempts, expiring leases, stale-worker write protection and scheduled recovery. AI drafts use a canonical fingerprint so JSONB key ordering cannot invalidate the queued source.
- Upstash REST request/login protection. The serverless profile opens no TCP Redis client, worker heartbeat or WebSocket listener. The Docker profile retains its existing queue and socket runtime.
- One workspace revision check per visible minute, with normal queries refreshed on change. Hidden tabs stop polling. The database revision changes in the same transaction as relevant mutations.
- A one-connection runtime pool per function instance, short idle connection retention, half-hourly maintenance, and zero-price OpenRouter model enforcement.
- Production-context guards, explicit Linux bcrypt packaging, and exclusion of `.env` files from function archives.
- Environment template, cloud bootstrap/model-check/optional encrypted-backup workflows and deployment instructions. The backup workflow requires user configuration and a real restore test before relying on it.

## Checks

| Check | Result |
| --- | --- |
| Existing backend suite with real PostgreSQL/Redis and fake providers | 92 tests passed |
| Node 22 serverless integration and platform guards | 20 tests passed |
| Frontend unit tests | 2 passed |
| Frontend lint | No warnings |
| Backend TypeScript build and frontend production build | Passed |
| Existing Python readiness tests | 3 passed |
| Product browser journey | Admin, Responder and Viewer; mocked AI; widths 1440, 1024, 768, 390 and 320; no page errors |
| Polling browser journey with simulated time | One revision request per unchanged visible minute; zero full-list requests in that interval; changed issue appears on next check; zero polls over three hidden minutes; zero socket-ticket requests |
| Netlify local function packaging | API, background worker and half-hourly scheduler recognized; native Linux bcrypt and generated Prisma included; zero `.env` files in inspected archives |
| Extracted function archive smoke check | API health responds under Node 22; unsigned worker invocation performs no work |
| Configuration checks | Netlify profile, Docker profile, workflow YAML syntax, shell syntax and whitespace checks passed |

All integration/browser/load data was synthetic and isolated from the user's running Docker product. Test services used separate ports and databases. They were removed after verification.

## Local load check

300 requests at 20 concurrent clients across two organizations. Work included scoped issue lists, dashboard aggregates, team lists, cached mock-AI submissions, insights, saved views and issue work.

| Measurement | Result |
| --- | ---: |
| Failed requests | 0 |
| Median response | 82.4 ms |
| p95 response | 149.4 ms |
| p99 response | 164.3 ms |
| Maximum | 167.5 ms |
| Throughput | 216.24 requests/second |

These are localhost emulator results with simulated Upstash transport and mock AI. They do not include Netlify/Neon cold starts, internet latency, hosted concurrency limits, credit exhaustion or real inference. This is a hosting adaptation, not a measured cloud speed improvement over Docker. The earlier comparable before/after performance measurements remain in [PERFORMANCE.md](PERFORMANCE.md).

Sanitized reports: [load](performance/2026-12-12/serverless-load.json), [polling](performance/2026-12-12/serverless-polling.json), [roles and viewport checks](performance/2026-12-12/serverless-browser.json).

The first hosted deployment still needs account credentials, a serving free AI model, a small real AI/SMTP check if enabled, and a backup restore into a separate database. Free-tier quotas and availability remain operational limits.

# Tracelorn: private workspaces and OpenRouter

For free hosting without a payment card or VPS, use [the Netlify + Neon + Upstash guide](DEPLOY_FREE.md). This document covers the Docker/server profile.

Tracelorn supports a single internal team and multiple separate organizations. Each workspace has its own issues, team roles, notifications, dashboard aggregates, realtime room and AI generation allowance. One account can belong to several workspaces with different roles. Public demo mode remains available as a separate installation with fictional, read-only data. The interface calls records **issues**; existing `/incidents` API paths, database tables and event identifiers remain compatible.

This is a working product foundation, not a claim of completed enterprise certification or unlimited scale. Use one API instance with PostgreSQL and Redis. Billing/subscriptions, SSO, and multi-instance socket coordination are not implemented. Self-service recovery and email verification require configured SMTP delivery; verification is available but is not enforced at signup. Keep signup invitation-only for a controlled rollout; do not advertise verified email identities. Invitation links are bearer secrets, tied to one email, valid for seven days, stored hashed and consumed once. Share them privately. The app does not send invitation messages.

See [phased productivity features and local role-test accounts](IMPLEMENTATION_PHASES.md) for My Work, templates, tasks, collaboration, account controls, and AI drafting.

## 1. Create a separate local product environment

Install Docker Desktop and start it. From the repository root:

```sh
cp docker/product.env.example .env.product.local
```

Do not overwrite an existing file. Edit `.env.product.local` and replace `POSTGRES_PASSWORD`, `API_PROXY_SECRET` and `METRICS_TOKEN` with independent random values. Generate each using `openssl rand -hex 32`; do not reuse a value. The password must be URL-safe. This ignored file is local configuration, not a file to commit or share.

Keep `DEMO_MODE=false`. The new project name below creates separate volumes. Stop an older stack occupying ports 3000, 3001, 5433 or 6380, or change all matching ports and URLs consistently. Do not switch a populated demo database into product mode. Never run `seed:demo` against product data.

## 2. Configure real hosted AI

Create an account and key in [OpenRouter's key settings](https://openrouter.ai/settings/keys). Keep the key on the server. Configure a small key spending limit in OpenRouter before enabling paid models; daily app quotas count generation reservations, not dollars or tokens.

In `.env.product.local`, set:

```dotenv
AI_PROVIDER=openrouter
OPENROUTER_API_KEY=your-private-openrouter-key
AI_MODEL=meta/muse-ember-1.1:free
OPENROUTER_MAX_PROMPT_PRICE=0
OPENROUTER_MAX_COMPLETION_PRICE=0
OPENROUTER_REASONING_EFFORT=low
AI_WORKER_CONCURRENCY=1
AI_DAILY_GENERATIONS=15
AI_GLOBAL_DAILY_GENERATIONS=20
```

The example defaults to **$0-only inference**. `meta/muse-ember-1.1:free` had healthy endpoints advertising structured output in the [public endpoint metadata](https://openrouter.ai/api/v1/models/meta/muse-ember-1.1:free/endpoints) during implementation. It is a candidate for live evaluation, not a benchmarked recommendation. Free models can be unavailable, quota-limited, or incompatible with privacy requirements. `openai/gpt-oss-120b:free` had no serving endpoints during this implementation; do not assume the free suffix makes that model usable. No free model is guaranteed permanently available.

If you later choose paid inference, change `AI_MODEL` to `openai/gpt-oss-120b` and explicitly set, for example, `OPENROUTER_MAX_PROMPT_PRICE=1` and `OPENROUTER_MAX_COMPLETION_PRICE=2`. This allows providers charging at most $1 per million input tokens and $2 per million output tokens; these are price ceilings, not a prepaid balance or monthly budget. Recheck current prices and set an account/key budget before enabling it. The app never switches from a free model to a paid model automatically.

The adapter sends strict JSON Schema and `provider.require_parameters=true`, disallows data-collecting providers and per-request charges, and enforces the configured token-price ceilings. It can fall back between eligible providers of the **same selected model**. It does not configure fallback models, tools, web plugins, or automatic free/paid routers. If no endpoint satisfies the policies, it fails rather than weakening them. OpenRouter's per-provider schema enforcement varies; local schema and citation validation remains mandatory. Privacy routing relies on OpenRouter's provider policy information and is not a contractual data-retention guarantee.

Each request is limited to 1,800 completion tokens and bounded evidence excerpts. Concurrent identical requests share one job and saved answers are reused. New issue content invalidates the old answer. Transient failures get at most two attempts; credit, quota, configuration and validation failures do not automatically retry. Quotas are per workspace plus a deployment-wide daily cap, shared across every organization using the account. The daily windows begin with their first reservation; they do not necessarily match OpenRouter's quota-reset time. Failed reservations/attempts can consume allowance. Defaults are deliberately conservative, not a guarantee of staying within an external account's quota.

Recognizable credentials in free text are redacted before queueing and inference; redaction is best-effort. Review issue content before sending real confidential information to any external provider. API keys are never forwarded to the browser or included in issue prompts. Neither free inference nor Dokploy supplies hosting for the rest of the application.

Muse Ember reports mandatory reasoning with a default effort of `max`. Set `OPENROUTER_REASONING_EFFORT=low` to leave room for the JSON answer within the unchanged 1,800-token total output limit. Reasoning tokens count against that same limit. Do not set `none` for models that require reasoning; leave the setting blank for models without this control. The metadata check also checks endpoint support for a configured reasoning parameter. See [OpenRouter reasoning controls](https://openrouter.ai/docs/guides/best-practices/reasoning-tokens).

If a smoke test fails with `AI_INVALID_OUTPUT`, it now prints a safe validation reason such as `output_truncated`, `schema_mismatch`, `unknown_evidence`, or `uncited_claim`. It does not print rejected provider text, prompts or keys. `output_truncated` means the model did not finish before its token limit; it must not be treated as a valid explanation. Recreate both API and AI worker after changing reasoning settings.

## 3. Start the local product

```sh
docker compose --env-file .env.product.local -p tracelorn-product \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml \
  up --build -d --wait
```

Open [localhost:3001](http://localhost:3001), choose **Create your workspace**, and create an account with a password of at least 12 characters (maximum 72 UTF-8 bytes). You become admin of a new, empty private workspace. Other people signing up create their own workspaces; they cannot see yours. Invite your team through **Team → Invite a teammate**. Choose Viewer, Responder or Admin and copy the private invitation link. The recipient can sign in or create an account through that link even when ordinary signup is closed.

For an internal team, change `REGISTRATION_ENABLED=false` after creating the first account, then recreate `api` with the same Compose command using `up -d --wait api`. Existing logins and invitation-based signup continue to work. Admins can change roles and remove members; affected sessions are revoked. At least one admin must remain. Accounts can join up to ten workspaces; workspaces currently support up to 100 members. Use the workspace name in the sidebar to switch or create another workspace. Switching rotates the session and clears browser caches and sockets; other tabs reload to pick up the new session.

To start with registration closed from the beginning, create the first admin using the bootstrap command in section 6.

## 4. Check and test real AI

First check public metadata (no inference, issue text or account credential is sent):

```sh
docker compose --env-file .env.product.local -p tracelorn-product \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml \
  exec api bun dist/scripts/check-ai.js
```

This fails when no endpoint advertises the necessary structured-output parameters within your price ceilings. A pass does not establish privacy eligibility, key validity, quota or answer quality.

Next make **one live inference request with fictional evidence**, without writing a database result:

```sh
docker compose --env-file .env.product.local -p tracelorn-product \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml \
  exec -e AI_LIVE_TEST=true api bun dist/scripts/smoke-ai.js
```

This uses the configured provider and can spend credits. Review the result: 18% of fictional checkout requests failed, the cause is unconfirmed, and recovery is not recorded. The script checks output shape and valid citations; these checks cannot prove factual accuracy.

In the app, open **Issues → Create issue**, record a fictional problem, and click **Explain this issue**. Verify evidence links, reload to verify persistence, add a note, and generate the updated explanation. The model runs remotely; the app, database, Redis and worker run locally for this test. Do not paste keys into chat or `NEXT_PUBLIC_` variables.

## 5. Test without a key and inspect failures

For a no-cost local workflow test, set `AI_PROVIDER=mock`, `AI_MOCK_SCENARIO=success` and `OPENROUTER_API_KEY=` in the local file. Recreate both `api ai-worker` with the same Compose command using `up -d --wait api ai-worker`. The UI labels mock output explicitly. Mock tests do not validate real AI quality. For failure scenarios and backend test-service setup see [AI local testing](AI_LOCAL_TESTING.md).

```sh
docker compose --env-file .env.product.local -p tracelorn-product \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml \
  logs -f api ai-worker
```

`AI_CONFIGURATION`: check key, pinned model, schema support, privacy eligibility and price caps. `AI_CREDITS_EXHAUSTED`: replenish the account or choose an eligible free endpoint. `AI_RATE_LIMITED`: wait for the provider's allowance reset. `AI_DAILY_LIMIT`: the app's workspace or shared daily reservation allowance is exhausted. Existing saved results remain readable. Invalid output is rejected, not displayed as an answer.

For non-container development use Bun 1.3.14, configure `backend/.env` with matching values and `AI_ENABLED=true`, migrate, then run `bun run dev` and `bun run dev:ai-worker`. `bun run ai:check` and `AI_LIVE_TEST=true bun run ai:smoke` are the corresponding source commands. Start the frontend with its normal setup. No local model server is required.

## 6. Bootstrap an invitation-only installation

On a fresh migrated database with no users, the bootstrap script creates exactly one private workspace and its first admin. It refuses existing users and does not overwrite accounts or passwords. In a terminal, enter these values interactively so the password is not part of a command in shell history:

```sh
read 'BOOTSTRAP_ADMIN_NAME?Your name: '
read 'BOOTSTRAP_ADMIN_EMAIL?Your email: '
read -s 'BOOTSTRAP_ADMIN_PASSWORD?Admin password (12–72 UTF-8 bytes): '
read 'BOOTSTRAP_WORKSPACE_NAME?Workspace name: '
export BOOTSTRAP_ADMIN_NAME BOOTSTRAP_ADMIN_EMAIL BOOTSTRAP_ADMIN_PASSWORD BOOTSTRAP_WORKSPACE_NAME

docker compose --env-file .env.product.local -p tracelorn-product \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml \
  exec -e BOOTSTRAP_ADMIN_NAME -e BOOTSTRAP_ADMIN_EMAIL -e BOOTSTRAP_ADMIN_PASSWORD -e BOOTSTRAP_WORKSPACE_NAME \
  api bun dist/scripts/bootstrap.js

unset BOOTSTRAP_ADMIN_NAME BOOTSTRAP_ADMIN_EMAIL BOOTSTRAP_ADMIN_PASSWORD BOOTSTRAP_WORKSPACE_NAME
```

The prompt syntax above is for macOS's default zsh. In Dokploy, when deployment is authorized, run the same compiled bootstrap script from the API service's terminal with those temporary environment values; remove them afterward. For a host/source checkout, `bun run workspace:bootstrap` is equivalent.

## 7. Dokploy configuration and release boundary

Follow the [step-by-step production deployment walkthrough](DEPLOY_PRODUCT.md) and its dedicated product environment template when publishing the real product.

For a repeatable local browser check with signup enabled and `AI_PROVIDER=mock`, install `scripts/requirements-browser.txt` and Chromium, then run `python scripts/product_browser_smoke.py --base-url https://localhost:13443 --allow-write`. This URL is the local Dokploy verification overlay; use `--base-url http://localhost:3001` for the generic local stack. The script creates synthetic accounts and workspaces. On a separate disposable stack, `python scripts/product_load.py --base-url https://localhost:13443 --allow-write --requests 300 --concurrency 20` checks scoped lists, aggregates, team data and cached mock explanations under concurrent requests. It refuses non-local hosts and live AI. Both scripts write their reports and screenshots under `/tmp` by default. Load-check results depend on the host and are not a capacity promise.

Use the standalone [Dokploy profile](DOKPLOY.md) and its image publication process when deployment is authorized. For product mode set `DEMO_MODE=false`, choose a **new** database/project/volumes, and set `REGISTRATION_ENABLED=false` for a private rollout. API and AI-worker receive OpenRouter settings through the shared Compose mapping. Set `COMPOSE_PROFILES=ai` and `AI_ENABLED=true` together. Bootstrap the first admin, then invite teammates. Public signup is optional for SaaS trials but requires further email/account-abuse hardening before an unrestricted launch.

The product mode adds no always-on service. Keep the existing small-host limits and one API instance. Separate workspace quotas cannot increase the shared provider cap. Run database migration checks, isolation tests, browser journeys, backup/restore checks and a measured load test on the actual intended host before announcing production capacity. Use mocked AI for load tests and a small live smoke test for the hosted model. Free model or VM capacity is not an uptime guarantee. This work does not deploy or publish images.

Stop locally without deleting data:

```sh
docker compose --env-file .env.product.local -p tracelorn-product \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml down
```

Do not add `--volumes` to a product shutdown. Configure encrypted backups outside the host and prove a restore before storing important team data.

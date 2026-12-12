# Tracelorn: free hosting without a payment card

This is the no-card deployment profile. The Oracle/Dokploy guide is a different profile that requires a server. Nothing in this guide has been deployed automatically. The changes must be reviewed and published to GitHub before Netlify can build them.

## What runs where

| Component | Service | Behaviour |
| --- | --- | --- |
| Website and authenticated proxy | Netlify Free, Next.js | HTTPS on a free `netlify.app` subdomain |
| API | Netlify Function, Node 22 | Existing Express routes, private sessions and workspace permissions |
| Database, attachments, AI results and job queue | Neon Free PostgreSQL | Use its pooled connection for runtime and direct connection for migrations |
| Request/login rate limits | Upstash Free Redis REST | HTTPS requests; no TCP polling, BullMQ heartbeat or always-running Redis client |
| AI and assignment email jobs | Netlify Background Function | Saved in PostgreSQL; one job at a time, bounded attempts and restart recovery |
| Due reminders and cleanup | Netlify Scheduled Function | Every 30 minutes; wakes a background function |
| AI inference | Existing OpenRouter account | Concrete `:free` model; both price ceilings zero; no paid model fallback |
| Optional encrypted backups | GitHub Actions | Weekly encrypted snapshot; no plaintext database uploaded |

The deployed app needs no laptop, Docker host, VPS, Dokploy subscription or separately hosted worker. Docker remains supported for development and testing.

Free tiers have quotas, cold starts and no uptime guarantee. This profile suits a small working product and recruiter demonstrations. It cannot promise unlimited users or continuous availability for ₹0. With no card and no paid upgrade, exhausted allowances can stop the service.

## 1. Prepare the code

1. Finish reviewing and testing these changes. Do not deploy a branch that lacks `netlify.toml`, `backend/netlify/functions/`, the new migration and this guide.
2. When ready, publish the reviewed branch to GitHub. Merge it into the repository's default branch if you want the manual setup workflows to appear under **Actions**.
3. Keep `.env.product.local`, `.env`, `.env.local`, database dumps and API keys out of GitHub. The examples contain placeholders only.
4. Do not copy the local testing users/passwords into the public product. The cloud database starts empty.

## 2. Create the free accounts

Use GitHub sign-in where offered. Select **Free**, keep spending upgrades disabled and skip any optional paid additions. If a provider now insists on a card, stop and recheck its current policy rather than accepting a paid plan.

1. Create a [Netlify account](https://app.netlify.com/signup). Choose the Free plan. You will connect the repository in step 5.
2. Create a [Neon account](https://console.neon.tech/). Create a Free project named `tracelorn`. Choose PostgreSQL 17 (matching the backup client); use a region close to your Netlify Functions region. Keep autosuspend enabled. In **Connect**, copy the PostgreSQL connection string with **connection pooling enabled** into private notes as `DATABASE_URL`. Turn pooling off and copy the direct string as `DIRECT_DATABASE_URL`. Preserve the SSL parameters in both URLs. These URLs already contain a database password; do not invent a second one.
3. Create a claimed [Upstash account/database](https://console.upstash.com/). Choose **Redis → Create Database → Free**, in a nearby region. Copy **REST URL** and **REST token**, not the `redis://` connection string. Do not enable pay-as-you-go or an anonymous temporary database.
4. Keep your existing [OpenRouter](https://openrouter.ai/keys) account/key. Adding credits is unnecessary for a free-only model. Do not enable paid fallbacks. Free model availability, provider privacy eligibility and daily limits can change.

## 3. Choose and check an AI model

1. Open [OpenRouter's free model catalogue](https://openrouter.ai/models?max_price=0). Pick an exact model ID ending in `:free`. It must support structured JSON output. The example model is a candidate from earlier development, not a promise that it still has a serving endpoint.
2. On GitHub, open **Actions → Check free AI model metadata → Run workflow**. Paste that exact ID. A successful run should report at least one compatible endpoint and `inferenceRequests: 0`. This workflow reads public metadata; it does not use your API key or generate an answer.
3. If the check fails, select a different free model. Keep both price limits at `0`. Do not replace the model with `openrouter/auto`, a paid model or an online/plugin variant.
4. Metadata cannot prove output quality or your account's remaining allowance. Start with AI disabled for deployment, then enable it and generate one explanation as described below.

## 4. Prepare the environment values

Use [`docker/netlify.env.example`](../docker/netlify.env.example) as the complete list. Paste the values into Netlify's environment-variable form; do not commit a filled copy.

Generate three **different** random 64-character hexadecimal strings using your password manager: one each for `API_PROXY_SECRET`, `SERVERLESS_JOBS_SECRET`, and `METRICS_TOKEN`. Alternatively, this local command generates one string without starting the app: `openssl rand -hex 32`. Run it three times and save each output privately.

Replace every placeholder. Important settings:

| Variable | Value |
| --- | --- |
| `HOSTING_MODE` | `serverless` |
| `NODE_ENV` | `production` (set in the UI; build-only variables do not become function variables) |
| `APP_ORIGIN`, `CORS_ORIGINS` | Your exact `https://YOUR-SITE.netlify.app` URL, without a trailing slash |
| `DATABASE_URL` | Neon pooled connection string |
| `DIRECT_DATABASE_URL` | Neon direct connection string |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Upstash REST credentials |
| `API_PROXY_SECRET`, `SERVERLESS_JOBS_SECRET`, `METRICS_TOKEN` | Three separate random secrets |
| `TRUST_PROXY`, `TRUST_FRONTEND_PROXY` | `1`, `true` |
| `DEMO_MODE`, `REGISTRATION_ENABLED` | `false`, `false` |
| `NOTIFICATION_EMAIL_ENABLED` | `false` initially |
| `AI_ENABLED` | `false` initially; change to `true` after login works |
| `AI_PROVIDER`, `AI_MODEL` | `mock`, `mock` initially; switch to `openrouter` and the checked `:free` ID when enabling real AI |
| `OPENROUTER_API_KEY` | Leave empty initially; add your private key when enabling real AI |
| Both `OPENROUTER_MAX_*_PRICE` values | `0` |
| `OPENROUTER_REASONING_EFFORT` | `low` if the chosen endpoint supports it |
| `AI_WORKER_CONCURRENCY` | `1` |
| `AI_RATE_LIMIT_POINTS`, `AI_DAILY_GENERATIONS`, `AI_GLOBAL_DAILY_GENERATIONS` | `2`, `15`, `20` |
| `AI_TIMEOUT_MS`, `AI_RESULT_RETENTION_DAYS` | `30000`, `7` |

Leave `API_INTERNAL_URL`, `REDIS_URL`, `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_SOCKET_URL` unset. The server-side proxy derives the API function URL from `APP_ORIGIN`. The checked-in build configuration sets periodic refresh automatically. Never put keys or passwords into a `NEXT_PUBLIC_*` variable.

## 5. Connect Netlify and deploy when ready

1. Open **Add new project → Import an existing project → GitHub** and choose `abdmohd2003/INCIDENT_app`.
2. Choose the branch containing the reviewed changes. Restrict production credentials to this deployment. Disable deploy previews and branch deploys; the checked-in configuration also refuses their builds and function execution.
3. Use the checked-in `netlify.toml`. The base directory is `frontend`, build command is `bash ../scripts/build_netlify.sh`, publish directory is `frontend/.next` when shown relative to the repository root (or `.next` relative to the base), and functions are `backend/netlify/functions` relative to the repository root. Do not add an SPA catch-all redirect.
4. Reserve your site's unique `netlify.app` name. Copy that exact HTTPS URL into `APP_ORIGIN` and `CORS_ORIGINS`.
5. Add the variables from step 4 **only to the production context**. `DATABASE_URL` is needed by Functions; `DIRECT_DATABASE_URL` by Builds for migrations; the other application secrets are needed by Functions. Free accounts may expose only **All scopes**; that is sufficient and does not require upgrading. Production context is essential. Keep values marked secret where supported.
6. Click **Deploy** only after the values are complete. The build installs dependencies, generates Prisma, compiles the backend, applies production migrations using the direct URL, and builds Next.js. Netlify's Next.js adapter supplies the website runtime.
7. Verify the build succeeds. Under **Functions**, expect `api`, `process-jobs` (background), `maintenance` (scheduled), and the Next.js adapter's function(s).
8. Visit `https://YOUR-SITE.netlify.app/_api/health/ready`. Expect HTTP 200 with `status: ready`. This checks the database and Redis REST, not live AI or SMTP.

Deployments and background work consume the same Free allowance. Avoid repeated production redeploys while experimenting. Changing a secret/model may require a redeploy so all function instances receive the new configuration.

## 6. Create your first admin entirely in the cloud

1. On GitHub open **Settings → Secrets and variables → Actions → New repository secret**.
2. Add `NEON_DIRECT_DATABASE_URL` using the direct Neon URL.
3. Add `BOOTSTRAP_ADMIN_NAME`, `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` (12–72 UTF-8 bytes; use a unique strong password), and `BOOTSTRAP_WORKSPACE_NAME`.
4. Open **Actions → Create first product workspace → Run workflow**. Choose the reviewed branch. Enter exactly `CREATE FIRST ADMIN`.
5. Wait for success. The script refuses to overwrite a database that already contains users. If you already created an account, use that account instead of resetting the database.
6. Open the Netlify website, sign in with that email/password, and verify the workspace name.
7. Remove the four `BOOTSTRAP_*` secrets. Keep the direct database secret only if you enable backups. Never paste your password into an issue, workflow input or chat.
8. Invite a Responder and a Viewer from workspace settings. They must accept the invitation with the invited email. Members in other workspaces do not automatically become assignees.

Public signup stays closed to protect the free quotas. If you later want anyone to create their own private workspace, set `REGISTRATION_ENABLED=true` and redeploy. The app supports multiple organizations either way. Email verification is available but is not currently required for registration, so open signup needs closer abuse monitoring.

## 7. Test the deployed product

1. As Admin, create an issue, assign the Responder, add a task, comment, and resolve it after completing the task.
2. As Viewer, confirm read access and absence of mutation controls.
3. In a second visible window, confirm another member's changes appear within roughly a minute. Click **Auto refresh · 1 min** to refresh immediately. This profile does not use WebSockets. Hidden tabs stop polling.
4. Set `AI_PROVIDER=openrouter`, `OPENROUTER_API_KEY` to your private key, `AI_MODEL` to the exact checked `:free` ID, and `AI_ENABLED=true`; keep the zero price ceilings and redeploy. Click **Explain this issue** once. Expect queued → processing → ready. A repeated request for unchanged evidence reuses the stored answer.
5. Check `process-jobs` logs if it stays queued. The API must dispatch to the exact canonical origin using the same `SERVERLESS_JOBS_SECRET`. Do not expose that secret to the browser.
6. Test rough-note drafting; review the result before creating an issue. AI does not make autonomous operational decisions.
7. Under Netlify's scheduled function UI, use **Run now** for `maintenance`. Overdue reminders are in-app and may arrive on the next half-hour run; each batch processes at most 10 due issues. Larger backlogs take more runs.
8. Test invitations, export, sign-out, and session revocation. Don't load-test the free cloud endpoints: local tests are provided below and do not consume hosted quotas.

## 8. Optional free email

Keep email disabled until the main workflow works. If your Gmail account supports app passwords, enable two-step verification and create a dedicated app password. Use `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=587`, `SMTP_SECURE=false`, `SMTP_USER=your-address`, `SMTP_PASS=the-app-password`, and `SMTP_FROM=your-address`. Then set `NOTIFICATION_EMAIL_ENABLED=true` and redeploy. Never use your normal Gmail password. Some managed accounts do not allow app passwords.

SMTP supports recovery/verification email and assignment email; watchers, mentions and due reminders remain in-app. Gmail has sending limits and is suitable only for small volumes. Email may be delivered more than once if an invocation ends after SMTP accepts a message but before the database records completion. Password recovery mail is sent during its request; an SMTP outage can make that operation fail and should be retried.

## 9. Optional encrypted backups

1. Generate an `age` key pair using a trusted installation: `age-keygen -o tracelorn-backup-key.txt`. This is a one-time key-generation step, not a locally running service. Store the private key offline/in your password manager; it must never go into GitHub or Netlify. Keep a second safe copy.
2. Save the public `age1...` recipient as the GitHub Actions secret `BACKUP_AGE_RECIPIENT`. Retain `NEON_DIRECT_DATABASE_URL` as another secret.
3. In **Settings → Secrets and variables → Actions → Variables**, add `TRACELORN_BACKUPS_ENABLED=true`.
4. Run **Actions → Encrypted product backup → Run workflow** once. Download the encrypted artifact and retain an offline copy. Scheduled backups run weekly at 02:23 UTC (07:53 India time). The artifact expires after seven days; this is not long-term backup storage.
5. The workflow refuses artifacts larger than 50 MiB to protect the free artifact allowance. Other workflows also use storage; remove old artifacts and monitor usage. A larger database needs another backup destination.
6. Prove a restore into a **new disposable Neon project/database** before relying on backups. Decrypt with `age -d -i tracelorn-backup-key.txt -o tracelorn.dump tracelorn.dump.age`, restore with a matching PostgreSQL client into that empty database, and verify users, workspaces and issues. Never restore over the live database as a test. Delete plaintext dumps after checking.

## Quotas and operational limits

Verified against official documentation on 12 December 2026; check the dashboards again before launch:

- [Netlify Free](https://www.netlify.com/pricing/): 300 shared credits/month. Production deploys, requests, bandwidth and compute all count. Usage can pause the site when the allowance is exhausted. Do not add paid auto-recharge.
- [Neon Free](https://neon.com/pricing): 1 GB storage and 100 CU-hours/month per project at the time checked. Keep autosuspend enabled; do not install a keep-alive ping. The runtime pool uses one connection per function instance and releases idle connections after a second. More instances still mean more total connections.
- [Upstash Free](https://upstash.com/pricing/redis): 250 MB and 500,000 commands/month at the time checked. Avoid worker heartbeats and unnecessary polling. Rate limiting fails closed during an outage instead of letting unprotected traffic through.
- [Netlify Background Functions](https://docs.netlify.com/build/functions/background-functions/) run for up to 15 minutes. This app works in short batches (at most 10 jobs/about 90 seconds, plus the final bounded provider call) and saves retry/lease state in PostgreSQL. The scheduled function only dispatches work; it does not perform long AI calls itself.
- Queued work normally starts immediately. After interruptions it can resume on an active revision check or the next scheduled recovery. It is not an exact-time job scheduler. AI admission is durable; deleting Redis rate-limit keys does not reset the AI allowance.
- Existing file limits remain 256 KiB/file, 10 files/issue and 20 MiB/workspace. Monitor aggregate database storage across all workspaces. Completed/failed job payloads are cleared and old terminal jobs are removed after seven days; a retryable pending payload remains saved until it is processed or its workspace is deleted.
- Migrations run before the new deployment publishes. Current migrations are additive; future destructive schema changes require a staged migration and backup. A failed deployment can still have successfully applied its migration.
- Netlify rollbacks restore code, not database state. Restored code must remain compatible with the current schema.

## Local validation without real AI or cloud accounts

The normal Docker setup still works. Serverless checks use a separate disposable PostgreSQL database ending in `_test`, a separate Redis instance/prefix beginning `incident_test`, and mocked AI. Never point them at your product database.

After migrating those isolated services and installing backend dependencies, run from `backend` using **Node 22**:

```bash
NODE_ENV=test RUN_SERVERLESS_TESTS=true \
DATABASE_URL=postgresql://incident:incident-test@localhost:15435/incident_test \
REDIS_URL=redis://localhost:16385 REDIS_PREFIX=incident_test_free \
node --import tsx --test serverless-tests/profile.ts serverless-tests/platform.mjs
```

Node 22 is intentional for these checks: Netlify runs Node; the serverless HTTP adapter is not compatible with the current Bun HTTP implementation. Docker's existing Bun API/worker tests remain unchanged. CI runs both suites. The local browser harness is `backend/serverless-tests/serve.ts`; it refuses non-test databases and external HTTP requests.

Hosted cold starts, provider quotas, actual SMTP, and real AI output still need the small post-deploy checks above. Local results cannot establish cloud throughput or production uptime.

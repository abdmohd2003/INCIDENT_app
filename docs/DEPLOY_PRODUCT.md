# Deploy the Tracelorn product with Dokploy

For free hosting without a payment card or VPS, use [the Netlify + Neon + Upstash guide](DEPLOY_FREE.md). This document covers the Docker/server profile.

Prepared on 12 December 2026. These are deployment instructions, not evidence of a deployment. Current performance changes and the earlier feature phases must be reviewed, committed, pushed and pass CI before publishing a release. The local image tags used for benchmarks are not published release images.

## 1. Choose the server and understand the cost

Use a Linux VM with at least **2 vCPU, 4 GB RAM and 30 GB disk** for this app plus Dokploy. This is our initial sizing recommendation, not measured cloud capacity. The app's steady memory ceilings total 1,792 MiB with AI enabled and email disabled; Dokploy, its own database, ingress, the OS and filesystem cache need additional memory. Do not build images on a small production VM.

[Self-hosted Dokploy is free](https://docs.dokploy.com/docs/core/differences), installed on your own server; it does not provide a free VM. [Dokploy installation](https://docs.dokploy.com/docs/core/installation) lists supported Linux distributions and prerequisites. Ubuntu 24.04 LTS is an appropriate starting choice.

For a possible zero-cost VM, check [Oracle Always Free eligibility](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm). At this writing its published A1 allowance is **2 OCPUs and 12 GB total**, with 200 GB combined boot/block storage, in the home region. Choose only resources marked Always Free eligible and inspect the cost estimate. Availability and account eligibility vary; idle instances may be reclaimed. Do not confuse trial credits with permanent free resources. A paid domain, external backup storage, SMTP or paid AI may add costs. Do not assume guaranteed uptime from free infrastructure.

The browser, frontend, API, PostgreSQL, Redis and worker will all use the cloud once deployed. OpenRouter hosts inference remotely. Nothing needs to keep running on your laptop.

## 2. Prepare the release in GitHub

1. Review the current source changes and [performance report](PERFORMANCE.md).
2. Commit and push the reviewed changes to the intended release branch, then wait for **Verify application** to pass on that exact commit. Do not commit `.env.product.local`, real credentials, private benchmark state or database dumps.
3. In the repository's **Actions**, select **Build Dokploy release images → Run workflow** and choose that branch/commit. This is the existing manual image workflow; normal verification does not publish these images.
4. Wait for its AMD64 and ARM64 builds to succeed. Copy the full release commit SHA from its output.
5. Use all three published images, with that same full SHA:

```text
ghcr.io/abdmohd2003/incident_app-backend:FULL_COMMIT_SHA
ghcr.io/abdmohd2003/incident_app-maintenance:FULL_COMMIT_SHA
ghcr.io/abdmohd2003/incident_app-frontend:FULL_COMMIT_SHA
```

Make these GHCR packages public, or configure registry pull credentials in Dokploy. Keep the previous release references for rollback. Do not select `latest` tags.

## 3. Install and secure Dokploy on the VM

1. Create the VM, save the SSH key privately, and connect using the provider's SSH instructions. Run the following on the **Linux server**, not your Mac.
2. Ensure ports 80, 443 and 3000 are available. In the cloud firewall allow public 80/443; allow SSH and the initial Dokploy dashboard port 3000 only from your own IP. Check the host firewall as well. PostgreSQL and Redis must have no public inbound rules.
3. Read the current official installer before running it. The current documented command is:

```sh
sudo -i
curl -sSL https://dokploy.com/install.sh | sh
```

Run with the privileges required by [the official installation guide](https://docs.dokploy.com/docs/core/installation). The installer can install Docker as well. For a pinned Dokploy version use that release's installer, as the guide explains.

4. Open `http://SERVER_IP:3000` from your allowed IP and create your Dokploy administrator. Configure a separate HTTPS management hostname and enable account protection/2FA. Keep port 3000 restricted; do not expose an unclaimed setup screen publicly.

## 4. Set up DNS and HTTPS

Choose a hostname such as `app.example.com`. Create an A record pointing to the VM's public IPv4 address. Add an AAAA record only if IPv6 actually reaches the server. Wait for DNS to resolve correctly. Let ports 80/443 reach Dokploy's Traefik for routing and certificate issuance.

Use a real hostname with valid HTTPS. Production authentication uses Secure cookies, so an HTTP-only preview URL is insufficient. Keep the hostname exactly consistent with the environment values below.

## 5. Create the Compose service

1. In Dokploy create a project, then a **Docker Compose** service. Select Compose mode, not Stack.
2. Connect the GitHub repository and select the reviewed release branch/ref. Set the Compose path to **`docker-compose.dokploy.yml`**. Do not combine the local development or benchmark overlays with it.
3. Keep automatic deployments disabled for the initial controlled release.
4. Keep a stable service/project name across redeployments. Named database and Redis volumes must survive releases.

[Dokploy's Compose documentation](https://docs.dokploy.com/docs/core/docker-compose) explains repository configuration and the Environment editor. Our Compose file explicitly maps required variables to services; placing arbitrary extra variables in the UI does not automatically inject them.

## 6. Fill in the production environment

Paste [`docker/product.production.env.example`](../docker/product.production.env.example) into the Compose Environment editor.

1. Replace all three image references with the published release SHA.
2. Set `APP_HOST=app.example.com` without a scheme or path, and `APP_ORIGIN=https://app.example.com` without a trailing slash.
3. Generate three independent random values. Run `openssl rand -hex 32` separately for `POSTGRES_PASSWORD`, `API_PROXY_SECRET` and `METRICS_TOKEN`. Save them privately. **PostgreSQL still needs a password inside Docker.** Hex output is safe to embed in the database URL.
4. Keep `DEMO_MODE=false`, `REGISTRATION_ENABLED=false`, `POSTGRES_DB=tracelorn_product`, and use a fresh product project/database. Never point this at a fictional demo database or run a demo/test seed in production.
5. Keep `DOKPLOY_NETWORK=dokploy-network` unless your ingress uses another actual network name.
6. Keep production request limits at their defaults. The performance harness's raised rate limits are for an isolated test stack only.

The proxy secret also protects encrypted integration secrets. Keep it stable and backed up; replacing it without a migration makes existing GitHub connections unreadable. Do not reuse local testing secrets.

## 7. Configure OpenRouter

Create a private key in [OpenRouter settings](https://openrouter.ai/settings/keys). Paste it only into `OPENROUTER_API_KEY` in Dokploy. Never put it in GitHub source, the browser, a `NEXT_PUBLIC_` variable, or a Docker build argument.

Keep the template's `COMPOSE_PROFILES=ai`, `AI_ENABLED=true`, `AI_PROVIDER=openrouter`, the two zero price ceilings, one worker, and conservative per-workspace/global limits. The example model is a candidate: free endpoints, schema support, provider privacy eligibility and quota can change. The app does not automatically switch to a paid model. [OpenRouter free models](https://openrouter.ai/collections/free-models/) have provider/account limits, so saved explanations are reused and new work queues through one AI worker.

After deployment run the metadata check from the API service terminal:

```sh
bun dist/scripts/check-ai.js
```

Then make **one** live test with fictional evidence:

```sh
AI_LIVE_TEST=true bun dist/scripts/smoke-ai.js
```

The second command calls the provider; it can consume allowance/credits. Inspect factual accuracy as well as schema/citations. If a free endpoint is unavailable, select another compatible free model and rerun these checks; do not remove privacy/schema validation. Recreate both API and AI worker after changing AI settings. See [product setup](PRODUCT_SETUP.md) for safe error diagnostics and price-ceiling behavior. Never load-test a free hosted AI account.

## 8. Check routing and deploy

The Compose file already supplies Traefik routes and HTTPS redirects. It expects `web` and `websecure` entrypoints, a `letsencrypt` certificate resolver, and the external Dokploy network. Confirm these exist; adjust both resolver labels if your setup differs. Do not create duplicate routes in the Domains tab while keeping these labels.

One hostname serves normal requests through the frontend and its internal API proxy. `/socket.io` has a higher-priority route to the API. The database, Redis and workers have no published host ports. Do not add ports 5432/6379 or expose the API separately.

Click **Deploy** only after the image/configuration checks above. Watch service logs in order: PostgreSQL and Redis healthy → preparation exits successfully after applying migrations → API healthy → frontend healthy → AI worker healthy. Preparation on a fresh product database creates no demo records or users. Investigate a failed migration before proceeding; do not repeatedly reset volumes.

## 9. Create your first admin

On an empty migrated product database, the bootstrap script creates a private workspace and its first admin. It refuses to overwrite existing users.

Use SSH on the VM and its Bash shell. List containers and identify the API belonging to this product project:

```sh
docker ps --format '{{.Names}}\t{{.Label "com.docker.compose.service"}}'
```

Run the following in Bash, supplying that container name. Values entered at the prompts are not embedded in shell history; the password prompt hides input.

```bash
read -r -p 'Product API container name: ' TRACELORN_API_CONTAINER
read -r -p 'Your name: ' BOOTSTRAP_ADMIN_NAME
read -r -p 'Your email: ' BOOTSTRAP_ADMIN_EMAIL
read -r -s -p 'Admin password (12–72 UTF-8 bytes): ' BOOTSTRAP_ADMIN_PASSWORD
echo
read -r -p 'Workspace name: ' BOOTSTRAP_WORKSPACE_NAME
export BOOTSTRAP_ADMIN_NAME BOOTSTRAP_ADMIN_EMAIL BOOTSTRAP_ADMIN_PASSWORD BOOTSTRAP_WORKSPACE_NAME
docker exec -it -e BOOTSTRAP_ADMIN_NAME -e BOOTSTRAP_ADMIN_EMAIL \
  -e BOOTSTRAP_ADMIN_PASSWORD -e BOOTSTRAP_WORKSPACE_NAME \
  "$TRACELORN_API_CONTAINER" bun dist/scripts/bootstrap.js
unset BOOTSTRAP_ADMIN_NAME BOOTSTRAP_ADMIN_EMAIL BOOTSTRAP_ADMIN_PASSWORD BOOTSTRAP_WORKSPACE_NAME TRACELORN_API_CONTAINER
```

Sign in at the HTTPS app hostname. Create private invitations from Team for Admin/Responder/Viewer accounts and share each link with its intended person. Responders/admins should appear in **Issues → issue → Assignment**; viewers cannot be assigned. Do not import the shared local test credentials into production. Existing-user login does not need bootstrap. Creating separate customer workspaces is supported, but keep public registration disabled for the initial launch.

## 10. Back up, restore, and verify before inviting real users

1. Configure scheduled off-host PostgreSQL backups with retention and encryption/access controls. Attachments, users, issues, memberships and AI results live there. In the Compose service **Backups** tab, choose **PostgreSQL**, service **postgres**, database **tracelorn_product**, a private S3 destination, a daily cron schedule in your configured server timezone, and a retention count. Enable destination encryption where configured, then run a manual backup and inspect the destination. [Dokploy backup instructions](https://docs.dokploy.com/docs/core/databases/backups) describe these fields. Redis has no database-backup entry there; protect its persistent AOF volume separately. A named volume on the same VM is not a backup.
2. Restore a backup into a **separate staging database** and verify login, workspaces, issue counts and an attachment download. Do not rehearse restores against the live product database.
3. Preserve the Redis volume/AOF for pending work, stable secrets, Dokploy configuration and release image references. Treat database dumps and secret backups as private.
4. Verify HTTPS/cookie login/logout; Admin/Responder/Viewer permissions; private workspace boundaries; create/assign/comment/task/resolve/reopen; notifications; websocket reconnect; and one actual AI job through the worker. Check health/logs and restart counts.
5. Run the same bounded benchmark against an isolated staging copy on the actual target host before announcing capacity. The supplied harness deliberately refuses public hosts; use an SSH tunnel to staging or a reviewed staging-only runner. Do not seed or stress a real user's workspace. Keep AI mocked during load.

This release targets a controlled, invitation-only rollout. Email verification and password recovery require SMTP; verification is not enforced at signup. For email, set `COMPOSE_PROFILES=ai,email`, `NOTIFICATION_EMAIL_ENABLED=true`, and all required SMTP values, then test delivery and links. The email worker adds a 192 MiB memory ceiling. Until SMTP works, do not promise self-service recovery. Unrestricted SaaS signup needs further abuse controls and an enforced identity-verification policy.

## 11. Operate and release safely

Monitor response errors/latency, database size, available disk, Redis memory/queue depth, backup success, worker heartbeat and AI quota failures. Keep one API replica: multiple replicas require shared Socket.IO coordination, which is not implemented.

For each update: back up and confirm restoration, publish reviewed images, record previous references, change all three image tags together, redeploy, and run the acceptance checks. Reverting images does not undo a database migration. Use a forward fix or a rehearsed restore/recovery plan for incompatible schema changes. Never remove product volumes during an ordinary stop/redeploy.

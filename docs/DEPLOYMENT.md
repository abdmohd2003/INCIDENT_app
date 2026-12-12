# Production deployment

For self-hosted Dokploy on a small cloud VM, use the separate [Dokploy guide](DOKPLOY.md) and standalone Compose profile. The generic Caddy-based steps below are an alternative deployment route; do not merge their ingress or host-port settings into Dokploy.

This is a single-host public demo deployment, not a highly available SaaS topology. The repository supplies production images, database migrations, repeatable fictional fixtures, health probes, a browser smoke suite, and optional HTTPS ingress. Public hosting requires your own host and domain. No cloud resources or billable services are created by these files.

## 1. Prepare a dedicated environment

Use a new Compose project and database exclusively for fictional demo data. Preserve any existing application volumes. Copy `.env.example` to a private environment file and replace the database password, API proxy secret (32+ random characters), and metrics token (24+ random characters) with independent values.

Keep:

```dotenv
DEMO_MODE=true
REGISTRATION_ENABLED=false
NOTIFICATION_EMAIL_ENABLED=false
SESSION_TTL_SECONDS=3600
```

Production rejects proxy/metrics example placeholders, and demo mode rejects outbound email. The seed refuses unrelated records instead of deleting them. A public demo must not share a database with a real workspace.

## 2. Verify production images on localhost

```sh
docker compose --env-file .env -p incident-demo -f docker-compose.yml -f docker-compose.production.yml up --build -d --wait
docker compose --env-file .env -p incident-demo -f docker-compose.yml -f docker-compose.production.yml ps -a
```

The normal order is PostgreSQL/Redis → migrations → demo seed → healthy worker/API → frontend. `migrate` and `demo-seed` should exit with code 0. Other services should be healthy. Migrations use `prisma migrate deploy`; neither migration nor seeding resets the database.

Open `http://localhost:3001`, enter the demo, and run the browser smoke suite from the root README. Production cookies use Secure; localhost is the browser's local-development exception. Public visitors must use HTTPS.

If this is an older setup, add `API_PROXY_SECRET` to both server components and remove reliance on `JWT_SECRET`. API bearer tokens now represent live database sessions; old JWTs are invalid. `API_INTERNAL_URL=http://api:3000/api/v1` stays private inside Compose. Browser HTTP always targets the frontend's `/api/v1` proxy.

## 3. Connect a host and public DNS

Provision a Docker-capable host with durable storage and configure DNS for two distinct names that you own, for example `demo.example.com` and `socket-demo.example.com`. The example domains are not a working deployment.

Set the following for your actual names:

```dotenv
APP_HOST=demo.example.com
API_HOST=socket-demo.example.com
APP_ORIGIN=https://demo.example.com
CORS_ORIGINS=https://demo.example.com
NEXT_PUBLIC_SOCKET_URL=https://socket-demo.example.com
NEXT_PUBLIC_API_URL=https://socket-demo.example.com/api/v1
```

`APP_HOST` and `API_HOST` are hostnames without schemes. Browser socket URLs are embedded at build time, so rebuild after changing them. The legacy public API URL is only a fallback for socket origin; browser HTTP stays same-origin.

Open inbound TCP 80/443 to the ingress and your separately managed SSH access. Keep database, Redis, and application ports private. Use the optional public overlay:

```sh
docker compose --env-file .env -p incident-demo -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.public.yml up --build -d --wait
```

Caddy terminates HTTPS, redirects HTTP, and renews certificates when DNS, inbound ports, and persistent certificate storage are available. The socket hostname forwards `/socket.io/*`; other raw API paths return 404. [Caddy automatic HTTPS](https://caddyserver.com/docs/automatic-https).

The public overlay enables trusted forwarding for exactly this ingress: Caddy overwrites untrusted forwarded IP information by default, the frontend selects the ingress-supplied hop, and the authenticated internal API proxy forwards it to the API. Do not expose the frontend container directly or enable proxy trust behind an ingress that passes client-supplied forwarding headers unchanged. If adding a CDN or another proxy hop, re-evaluate this chain. [Caddy reverse proxy headers](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#headers).

Public certificate issuance, real DNS, and host firewall configuration require your account and are separate from local verification. Do not claim a live URL before checking it externally.

## 4. Release and rollback

Keep releases tied to Git commits and retain the previous built application images. Before upgrading a non-disposable database, take an off-host backup and confirm migration compatibility. Build/test the candidate before switching traffic.

Apply migrations once, then start the candidate images and wait for readiness. Verify:

- The landing page, one-click entry, sample incident, Notifications, and Team work from a new browser session.
- The live-update indicator connects through WSS.
- Cookies are HttpOnly, Secure, and SameSite=Strict; persistent tokens are absent from browser storage and response JSON.
- A direct incident write is rejected and the socket hostname does not expose raw API paths.
- Restarting the API/worker preserves data and restores readiness.

Rollback application images to the previous commit if checks fail. Schema changes must remain compatible with that version; do not automatically reverse database migrations or reset volumes. The added session/receipt tables are additive, but older JWT authentication is a different session protocol and requires users to sign in again when rolling between those releases.

## 5. Back up and rehearse restore

A named volume survives a container restart but is not an off-host backup. For the default local database user, create a backup without printing credentials:

```sh
docker compose --env-file .env -p incident-demo exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > incident-demo.dump
```

Store encrypted copies outside the host and apply a retention policy. Rehearse restoration into a new database, never over the running demo database. For the default `incident` user:

```sh
docker compose --env-file .env -p incident-demo exec -T postgres createdb -U incident incident_restore_check
docker compose --env-file .env -p incident-demo exec -T postgres pg_restore -U incident --no-owner -d incident_restore_check < incident-demo.dump
docker compose --env-file .env -p incident-demo exec -T postgres psql -U incident -d incident_restore_check -c 'SELECT count(*) FROM "Incident";'
```

Use the corresponding `-f` overlays consistently when operating a public deployment, and substitute the configured database user if it differs. Verify record counts and the sample journey before relying on a backup. Redis uses AOF persistence and no eviction; session tickets are deliberately ephemeral, while durable sessions remain in PostgreSQL.

## 6. Operate the demo

Check `/health/live` and `/health/ready` internally. Readiness includes database, Redis, queue, Socket.IO, and a required worker heartbeat. `/metrics` requires a bearer metrics token. Monitor public page availability, API failures/latency, database connections, Redis memory, worker heartbeat, and failed/old queue jobs. Configure external uptime alerts in your own monitoring account; they are not automatically provisioned here.

Inspect logs with `docker compose logs --tail=100 api worker frontend`. The production overlay bounds each long-running service's local Docker logs to three 10 MB files; also watch image/cache and volume disk usage. Keep operator secrets outside Git and the browser bundle. Optional Sentry must be configured through the host's private environment settings; authorization, cookie, and proxy credential headers are scrubbed before sending errors.

The API uses one Socket.IO instance. Add a shared adapter and repeat cross-instance testing before adding replicas. Public writes, organizations/tenants, a durable notification outbox, and post-incident reviews remain separate roadmap work.

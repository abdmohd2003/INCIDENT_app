# Release verification

Verified on 10 December 2026. The checks below used fictional records and isolated test services; no existing application database was migrated, seeded, reset, or restored over.

## Source checks

- Backend type checking and compilation passed.
- Frontend strict lint, type checking through the production build, and Webpack compilation passed.
- Thirteen backend integration/process tests passed: 69 assertions covering unauthenticated access, proxy enforcement, read-only permissions, current-role checks, fixture consistency/isolation, per-session receipts, token hashing, expiry/revocation, ticket replay, established socket expiry/logout, a complete responder workflow, competing status/reopen requests, and clean SIGTERM exit with an idle HTTP keepalive connection. Database and realtime checks use real local PostgreSQL/Redis.
- Two frontend redirect-boundary tests passed: seven assertions covering internal paths and rejection of external/script/backslash/header-style targets.
- Backend dependency audit: no advisories reported. Frontend high-severity gate: passed. A full frontend audit retains two moderate minimatch findings in development lint tooling; no cross-major override was forced into that tooling.

## Production images and startup

The complete production Compose stack was built and started in a new project with new volumes and verification-only credentials. API, worker, frontend, PostgreSQL 17, and Redis 7 became healthy. Migration and fictional seed containers exited successfully.

The browser journey passed against both a local optimized frontend and the production container image. It covered desktop and mobile entry, HttpOnly session behavior, absence of browser bearer tokens, CSRF rejection, read-only mutations, live socket connection, the guided response, private inbox state, refresh persistence, team/navigation/search, logout, deep links, overflow, case study, and 404 recovery. No page exceptions were observed. Screenshot inspection also found and corrected a collapsed mobile Team row.

Screenshots in `docs/screenshots` come from the real fictional application, not generated mockups. CI repeats the production-stack browser check and retains screenshots as artifacts.

## Operational checks

- Caddy configuration validation passed inside a network-isolated container. This checks configuration provisioning, not real DNS or public certificate issuance.
- A PostgreSQL custom-format dump was restored into a separate database in the disposable verification project. The restored workspace contained four users, twelve incidents, and three comments.
- API/worker restart recovery was verified: readiness recovered and all twelve incident records remained present.
- An additional shutdown rehearsal found idle keepalive connections delaying API termination. The corrected API drains active responses, closes remaining connections, and exits cleanly; a separate child-process regression test verifies exit code 0 without reaching the forced-exit deadline.
- Production services bind their host application/data ports to loopback. The optional ingress is the only public listener.
- Production log rotation, bounded database connections/timeouts, secret scrubbing, and a shutdown deadline are configured.

Remote GitHub checks are linked from the repository's Actions tab. Public HTTPS/DNS, host firewall rules, off-host backup retention, external uptime alerts, capacity testing, and a formal penetration test remain deployment/operator work. The repository does not claim an already-hosted public demo.

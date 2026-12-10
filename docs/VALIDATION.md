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

## Tracelorn redesign verification

The renamed interface passed the production-container browser journey on 10 December 2026, including its interactive walkthrough, Getting started guide, light/dark theme switch, incident search and clear, advanced filter disclosure, and modal navigation dismissal by keyboard. Overview, Incidents, and Getting started were checked at 320, 390, 768, 1024, and 1440 pixels with no document overflow. The original session, CSRF, viewer permissions, realtime, private notification receipts, search, logout, and deep-link assertions remain in the suite. No page exceptions were observed.

Frontend type checking, strict lint, two redirect tests (seven assertions), and the optimized production container build passed. Screenshots in this repository were refreshed from that build. No new runtime dependency was added; the interface uses the installed Motion library and self-hosted Geist files with their license.

A fresh evidence-only reviewer accepted the captured Investigate → Recover walkthrough transition at desktop size in normal and reduced-motion modes. Its scope was continuity, legibility, clipping, settled state, and reduced-motion differences. Capture overhead prevents claims about exact timing, frame rate, or performance on physical devices. The browser suite exercises the remaining walkthrough buttons.

The Taste template gate is an additional design heuristic, not the application test suite. Its initial pass reported 24 findings, including fixed viewport-height sections/footer, required kit class names, a prescribed scattered-letter moment, and recognition of the hand-built preview. Some point to template assumptions rather than functional failures. The final gate output and any remaining findings are recorded in UI_REVIEW.md; no complete Taste-gate pass or full accessibility certification is claimed.

The redesign CI run exposed an existing startup/shutdown race: SIGTERM could arrive before the fail-fast Redis client was ready, causing QUIT to reject. API and worker now share a close helper that sends QUIT to a ready client and disconnects a client still connecting. The isolated process regression passed locally after reproducing the failure; failed child-process output is now included in test diagnostics.

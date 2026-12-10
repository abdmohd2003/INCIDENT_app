# Incident app: recruiter demo and production-readiness plan

Assessed on 9 December 2026. Audience: recruiters and engineering interviewers. This pass is an assessment and implementation plan; no application changes or deployment were requested for this pass.

Implementation began on 10 December following authorization. The findings below preserve the original assessment; use [implementation status](IMPLEMENTATION_STATUS.md), [current architecture](ARCHITECTURE.md), and [release verification](VALIDATION.md) for the resulting application.

## Recommendation

Ship a polished, reliable public demo that explains your work immediately. Keep the existing Next.js + Bun/Express + PostgreSQL + Redis/BullMQ + Socket.IO architecture. It already provides enough technical depth for a portfolio; the immediate value is making that depth easy to see and proving it works.

The current app is a working foundation, but public launch should wait for dependency remediation, safe demo access, a verified production build, finished navigation, and deployment smoke tests. Start with fictional data and a one-click read-only experience. Add an isolated writable sandbox if time permits. Full SaaS tenancy, billing, enterprise SSO, and a custom paging system can remain future work.

## What is already built

- Login and registration, bcrypt password hashing, JWT authentication, and backend ADMIN/RESPONDER/VIEWER checks.
- Incident creation and editing, search/filter/sort/pagination, assignment, a forward status workflow, and a separate reopen action.
- Comments and transactionally recorded incident events.
- Dashboard counts, a 14-day chart, recent activity, and a mean time to resolve calculation.
- Socket.IO events with client query invalidation and reconnect refetching.
- Assignment notifications, an optional SMTP delivery worker, retry/backoff configuration, and job IDs based on notification IDs.
- Request logging with redaction, request metrics, optional Sentry, protected production metrics, liveness/readiness endpoints, environment validation, Dockerfiles, and database migrations.

These are portfolio strengths. Show them through a concrete incident story and a short architecture explanation.

## Verification performed

### Type checking and lint

- `backend: bun run typecheck`: passed.
- `frontend: bun run typecheck`: passed.
- `frontend: bun run lint`: passed with two warnings: unused `ListTodo` in the sidebar and internal navigation through `window.location.href` in the API client.

### Production builds

- `backend: bun run build`: passed.
- `frontend: bun run build`: blocked by the execution environment. Turbopack fails while creating a CSS helper process and binding a local port with `Operation not permitted`. A retry with escalated execution produced the same restriction. This does not establish an application compile defect or a successful production build.
- `frontend: bun run build --webpack`: passed, including compilation, TypeScript, and generation of all ten static pages. This verifies the documented alternative bundler, not the default Turbopack command. The chosen deployment build must still pass in CI and on the host.

### Dependency audit

Live `bun audit` queries against the current dependency graphs reported:

- Backend: **25 advisories** — 1 critical, 10 high, 12 moderate, 2 low.
- Frontend: **39 advisories** — 3 critical, 11 high, 22 moderate, 3 low.

These are package audit results, not confirmed exploit counts. They include overlapping dependencies, development tools, platform-specific conditions, and features that may not be used. Triage runtime reachability and build exposure separately.

Priority candidates include Next.js 16.3.8, Engine.IO, `ws`, body-parser, Zod, and Nodemailer. The Next.js advisories checked list 16.4.1 as a fix for the specific reported issues; select a currently maintained patched release, align `eslint-config-next`, regenerate the lockfile with Bun, and re-audit. Do not treat that minimum version as a guarantee that every advisory is fixed. One Next.js issue depends on image optimization on glibc Linux; another depends on particular `use cache` functions. Neither condition was demonstrated here. [Next.js image advisory](https://github.com/advisories/GHSA-2464-fhr4-w9xw), [Next.js cache advisory](https://github.com/advisories/GHSA-673q-mjm6-r5xr).

The Engine.IO advisory checked lists 6.6.12 as its patch. Check the Socket.IO dependency resolution, including nested `ws` versions, rather than only changing the top-level version. [Engine.IO advisory](https://github.com/advisories/GHSA-v775-f652-7rv6).

`shadcn` is currently a production dependency and brings a substantial tooling tree. Check whether it is needed at runtime; move CLI-only tooling to development dependencies or remove it if unused. Audit the final container as well as the source dependency graph.

### Containers and runtime integration

- Docker Compose is installed and `docker compose config --quiet` passed.
- Container state could not be inspected because the Docker daemon socket was unavailable.
- No database migration, seed, SMTP delivery, live API mutation, browser journey, or end-to-end integration test was run. No load-test results or uptime claims are implied.
- No automated test suite or checked-in CI workflow was found in the source inventory.

Existing uncommitted application changes were present before this assessment and were left intact. Secret environment files were not opened or copied into this report.

## The recruiter experience to build

Target journey: a visitor understands the project in 20 seconds and sees the main workflow in two minutes. These are design goals to validate, not measured outcomes.

1. **Public landing page.** Explain the problem, your role, and what you built. Primary action: “Explore demo.” Secondary actions: “View source” and “Watch walkthrough.” Show a real app screenshot and three concrete engineering decisions. The current `/` immediately redirects to `/dashboard` and then requires authentication.
2. **One-click demo access.** No email, sign-up, or copied password. Issue a bounded server-side demo session with actual VIEWER permissions. Clearly identify the fictional workspace and sample data.
3. **A guided incident story.** Start with “Checkout error rate increased after a release.” Show assignment, investigation, mitigation, resolution, comments, and the resulting timeline. Offer “Open in a second tab to see live updates” when a safe writable sandbox exists.
4. **Finished screens.** Every visible navigation link works. Notifications has real records and read states. Team has a useful member/role directory, even if administration remains outside the demo.
5. **Evidence nearby.** Link a concise case study, architecture diagram, actual test/CI results, and a 60–90 second recording. Include one tradeoff and one limitation you can explain in an interview.

Keep engineering details on the landing page, README, or case study. Keep the incident UI focused on operating incidents.

## Prioritized implementation backlog

P0 means required before publishing the public demo. P1 means high portfolio value after the safe read-only launch. P2 means optional differentiation.

### P0-1 — Remediate dependencies and make builds reproducible

**Evidence:** `backend/package.json`, `frontend/package.json`, both Bun lockfiles, and the live audits above. Docker images use the floating `oven/bun:1` tag; the frontend declares Bun 1.3.14 while the backend does not declare a package manager.

**Work:** Update affected packages in a controlled change, regenerate lockfiles, use a consistent pinned Bun runtime, keep build tools outside runtime images, and add a CI build. Review the backend postinstall command that synchronizes Prisma skills; a release install should have only necessary, understood lifecycle effects.

**Done when:** frozen installs, both production builds, type checks, and lint pass on clean CI; remaining advisories have documented scope and disposition; no reachable high/critical vulnerability remains unresolved without a justified mitigation.

### P0-2 — Establish a safe public demo boundary

**Evidence:** `backend/src/routes/auth.routes.ts` exposes registration; registered users receive VIEWER tokens; authenticated read routes expose the shared incident workspace and user directory. The schema has no workspace boundary. `backend/src/realtime/publisher.ts` broadcasts events to all authenticated sockets.

**Work:** For demo deployment, disable unrestricted registration, publish only fictional data, issue rate-limited expiring demo sessions, and prevent demo users from account administration, outbound email, or unrestricted writes. A shared read-only fictional workspace is acceptable for the first launch. Never deploy the existing development seed as a production admin bootstrap or publish its shared credentials as the access mechanism.

**Done when:** a visitor can enter without credentials; unauthenticated requests fail; demo VIEWER mutation attempts return 403; no real incident, email address, SMTP destination, or administrator secret is exposed.

**If writable access is added:** isolate records by server-validated sandbox/session ownership, scope every incident/comment/event/dashboard query and Socket.IO room, apply quotas and expiry, and prove visitor A cannot read or change visitor B’s data. Do not expose a global reset endpoint. This is a demo isolation feature, not a commitment to build full SaaS billing or organization management.

### P0-3 — Harden authentication and realtime session lifecycle

**Evidence:** `frontend/src/lib/auth/session.ts` persists JWTs in localStorage. HTTP authentication trusts token claims without checking current account/session state. Socket authentication runs at handshake; there is no expiry timer or revocation mechanism for established connections. Login reads a `redirect` query parameter directly into router navigation.

**Work:** Prefer a same-origin backend-for-frontend or server-issued HttpOnly, Secure, SameSite session cookie; include CSRF/origin protections for cookie-authenticated mutations. Add server-side expiry/revocation, validate internal redirects, and disconnect sockets on expiry or revocation. Clear query caches when identity changes. If maintaining normal accounts, normalize email identity consistently and replace demo seed passwords with explicit development-only behavior.

**Done when:** expired sessions stop both HTTP access and realtime delivery; logout invalidates the server session; browser storage contains no bearer credential; external or script-like redirect targets are rejected.

OWASP advises keeping session identifiers out of JavaScript-accessible web storage. [OWASP HTML5 security guidance](https://cheatsheetseries.owasp.org/cheatsheets/HTML5_Security_Cheat_Sheet.html).

### P0-4 — Use the production frontend and verify the full deployment

**Evidence:** `docker-compose.yml` selects frontend `target: development` with `NODE_ENV: development`, although `frontend/Dockerfile` already contains build/runtime stages. Browser API variables are build-time inputs in the production stage, but Compose currently supplies them as development runtime environment variables.

**Work:** Keep the local development setup; add an explicit production deployment configuration selecting the runtime image and supplying public API/realtime values during build. Set server-only internal URLs at runtime. Configure HTTPS/WSS, exact CORS origins, proxy trust, private datastore access, and platform secret storage. Keep metrics protected and demo SMTP disabled.

**Done when:** the deployed app runs a verified production build, contains no development role-preview switcher, talks to the correct HTTPS API, establishes WSS, survives a restart, and passes external smoke checks. Check Next.js production guidance against the installed version. [Next.js production checklist](https://nextjs.org/docs/app/guides/production-checklist).

### P0-5 — Fix demo data and remove visible unfinished paths

**Evidence:** the sidebar links to `/notifications`, which has no page. Team Settings says it will be built in Phase 11. Notifications has only a list endpoint, with no mark-read action. `backend/prisma/seed.ts` creates resolved incidents with past `resolvedAt` values but default current `createdAt`; the dashboard drops these negative durations, making sample MTTR misleading or empty. Re-running the seed creates more incidents.

**Work:** Add a deterministic, repeatable fictional demo fixture with chronological timestamps and recent activity; make reset an operator/isolated-sandbox action. Build the Notifications inbox and read state. Replace the Team placeholder with a member directory or remove the entry until finished. Add title/description/favicon metadata, useful 404/error recovery, visible connection state, and accessible mobile navigation. Either implement incident lookup in the command palette or describe it as navigation rather than incident search.

**Done when:** every visible link works; no phase/TODO copy remains; fixtures survive refresh and produce credible dashboard numbers; keyboard and mobile journeys work; failures explain how to recover.

### P0-6 — Add meaningful automated checks and launch evidence

**Work:** Add backend integration tests using disposable PostgreSQL/Redis, plus a small browser suite against the production build. Cover demo entry, authentication, VIEWER write rejection, incident create/assign/comment/resolve/reopen, invalid status rejection, notifications, and reconnect behavior. CI should typecheck, lint, audit, test, build images, and smoke-test startup/migrations. Never run destructive test setup against the demo database.

**Done when:** a clean CI run reproduces the important user journey and permission checks; the README links actual passing results. Claims about performance and reliability include measurement conditions.

### P1-1 — Make concurrent updates correct

**Evidence:** `transitionIncidentStatus` and `reopenIncident` check state before entering a transaction, then update by ID alone. Concurrent requests can apply a change based on stale state and record an inaccurate old-to-new event. Assignment accepts any user, including a VIEWER who cannot act on the incident.

**Work:** Use a version or conditional state update in the same transaction as the event; return 409 on conflict. Define eligible assignees and implement unassignment explicitly.

**Done when:** two concurrent changes produce one valid result and one conflict rather than contradictory history; assignees have permission to respond. Promote this to P0 before offering public writable demos.

### P1-2 — Guarantee recoverable notification work

**Evidence:** assignment commits the incident and notification before enqueueing email. Queue failure is logged and swallowed; no durable pending dispatch is created. Only assignment currently calls `createNotification`; status/comment notification enum values are not wired to their workflows. SMTP retries can also duplicate a delivery if a worker crashes after sending.

**Work:** Add a transactional outbox, retryable dispatch records, delivery status, failed-job inspection/replay, and stable deduplication keys. Treat SMTP as at-least-once unless the provider supports idempotency; do not claim exactly-once delivery. Generate in-app notifications for the intended status/comment/subscription events. Use a capture inbox or fake transport in the public demo.

**Done when:** killing the worker or interrupting Redis does not permanently lose pending work; recovery and failed-job handling are demonstrated by an integration test. This is a strong interview discussion because it solves a real failure mode. [AWS transactional outbox pattern](https://docs.aws.amazon.com/prescriptive-guidance/latest/cloud-design-patterns/transactional-outbox.html).

### P1-3 — Add one post-incident review workflow

**Work:** Add impact, contributing factors, what worked, and follow-up actions with owner/due date/completion. Reuse the existing incident timeline to prefill chronology. Link one action to an actual GitHub issue only if that integration is implemented.

**Done when:** the sample incident ends in a useful review with tracked follow-up work. This extends the product beyond a CRUD list and matches established incident-response practice. [Google SRE incident response](https://sre.google/workbook/incident-response/).

### P1-4 — Publish a credible project case study

**Work:** Write a short README overview with the live link, screenshot, walkthrough, reproducible setup, architecture, test commands, and deployment notes. Explain why there is a separate worker, why the event log is written transactionally, how realtime recovers, and where delivery guarantees stop. Add a few short architecture decision records and a changelog.

**Done when:** an interviewer can understand your ownership and three engineering decisions without reading the entire codebase. Use only results actually measured; avoid unsupported uptime, scale, or “enterprise-ready” claims.

### P2 — Choose one extra feature after the demo works

- **Service ownership and runbooks:** connect incidents to a service, owning team, and response checklist. Good fit for backend/full-stack roles.
- **Signed alert webhook:** ingest a synthetic monitoring alert with schema validation, deduplication key, signature, rate limit, and delivery log. Good evidence of integration design.
- **Acknowledgement and a simple escalation deadline:** record `acknowledgedAt` and responder ownership separately from incident status; show an overdue banner or captured notification. Mature paging systems separate acknowledgement from resolution. [PagerDuty escalation policies](https://support.pagerduty.com/main/docs/escalation-policies).
- **Useful analytics:** active SEV1 across all non-resolved states, acknowledgement time, time-to-mitigation, and date-range-specific median/p95 resolution time. Current `sev1Open` counts only OPEN incidents, and current MTTR spans all resolved incidents. Preserve lifecycle episodes if reopened incidents are included.
- **AI-assisted summary:** optional, after the above. Ground it in timeline/comments, label generated text, and require review. Keep API credentials and budgets server-side. A deterministic summary is enough for the initial demo.

Defer billing, custom SMS/phone paging, complex schedule rotations, multiple organizations, Kubernetes, and broad integrations. They add scope without improving the first recruiter visit enough to justify delaying launch.

## Deployment recommendation

Use a small managed deployment with five logical services: production Next.js frontend, long-running API with Socket.IO, notification worker, managed PostgreSQL, and private Redis-compatible storage suitable for BullMQ. Run migrations as a release job, separately from normal request serving.

Render is a reasonable candidate because its documented service model supports web services, WebSockets, background workers, and managed Postgres. Validate Bun/container compatibility, region, backup features, Redis policy, and current plan costs before selecting it. This is a fit recommendation, not a tested deployment or price quote. [Render service types](https://render.com/docs/service-types), [WebSockets](https://render.com/docs/websocket), [background workers](https://render.com/docs/background-workers).

Prefer services that stay available while you are applying for jobs. Keep a walkthrough recording as a fallback if hosting is unavailable. A single API replica is adequate for the first demo; document that it is not highly available. Before adding replicas, add a shared Socket.IO adapter and retest cross-instance events. WebSocket-only clients do not need polling stickiness, but cross-process broadcasting still needs an adapter. [Socket.IO Redis adapter](https://socket.io/docs/v4/redis-adapter/).

Set Redis persistence and an explicit no-eviction policy, monitor memory and queue age, and keep job payloads minimal. Queue durability and cache eviction have different needs. [BullMQ production guidance](https://docs.bullmq.io/guide/going-to-production).

Back up PostgreSQL and practice restoring it to a separate environment. A demo can use reproducible fixtures as a recovery tool, but persistence volumes alone are not backups. [PostgreSQL 17 backup/PITR documentation](https://www.postgresql.org/docs/17/continuous-archiving.html).

## Suggested delivery order

Rough planning estimate for one developer familiar with the project: **8–12 focused working days for the read-only public demo**, assuming dependency updates and hosting do not expose major compatibility issues. Add **4–8 days** for isolated writable sessions, concurrency protection, and recoverable notifications. These are estimates, not commitments.

1. **Foundation:** P0-1 and P0-2; settle the session design in P0-3. Finish with passing clean builds and a written demo permission boundary.
2. **Recruiter experience:** landing page, one-click entry, chronological fixtures, Notifications, Team directory, and a short guided scenario.
3. **Release confidence:** integration/browser tests, CI, production image/configuration, staging smoke tests, reset/restore rehearsal, and monitoring.
4. **Public launch:** custom HTTPS URL, README/case study, recording, and a final check from a fresh browser session and mobile viewport.
5. **Portfolio depth:** choose the writable sandbox, outbox, or post-incident review according to the roles you are applying for. Finish one thoroughly before adding more.

## Public launch gate

- [ ] One-click entry requires no recruiter account or email.
- [ ] All displayed records and identities are fictional.
- [ ] Read-only permissions are enforced by HTTP and realtime boundaries; writable sessions, if offered, are isolated and quota-limited.
- [ ] Dependencies are patched/triaged and frozen installs/builds pass in CI.
- [ ] Production containers use HTTPS/WSS and correct build-time URLs.
- [ ] Every visible page works and the demo scenario is coherent.
- [ ] Automated permission and main-journey checks pass against the production build.
- [ ] Restarts, worker recovery, fixture restoration, and basic monitoring are verified.
- [ ] Public demo cannot send arbitrary email or reset global data.
- [ ] README links the app, source, recording, architecture, and actual validation results.

The next implementation slice should be **patched dependencies + safe demo entry + landing page + reliable sample data**. That delivers the largest improvement to a recruiter’s first impression while establishing a safe launch foundation.

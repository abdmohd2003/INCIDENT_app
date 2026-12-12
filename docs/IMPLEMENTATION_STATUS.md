# Product and recruiter demo implementation

## Current product phase: private workspaces and OpenRouter

Implemented: private workspaces for internal teams and independent customer organizations, scoped membership roles, email-bound single-use invitation links, invitation-based account creation, workspace switching with session rotation and browser-cache/socket reset, member management, first-admin bootstrapping, and cross-workspace isolation of issues, team data, notifications, dashboard aggregates, AI source loading and realtime broadcasts. Concurrent admin changes retain at least one admin; role changes revoke sessions and clear/audit ineligible assignments. Existing records are migrated into a legacy workspace. Product and fictional demo installations use separate databases.

The interface now calls records **issues**; existing API/database/event identifiers remain compatible. New workspace and invitation screens follow the existing app design system and were checked at five responsive widths, including 320px. OpenRouter is a real backend provider with strict schema requests, output/citation validation, pinned model selection, privacy filters, zero-price defaults, optional explicit paid-price ceilings, per-workspace and global generation budgets, bounded retries and safe error handling. Recognizable free-text credentials are redacted before queueing. Model metadata and explicit single-inference smoke-test commands are available. See [product setup](PRODUCT_SETUP.md).

Local verification includes the complete backend regression suite, a final membership/realtime regression, frontend tests/types/lint, matching schema/migrations, production image builds, private-product browser workflows and organization-isolation checks. A bounded local HTTPS load check completed 300 requests with 20 concurrent clients, no failures and no cross-workspace data leaks: about 103 requests/second, p95 285ms. The workload covers scoped lists, aggregate dashboards, teams and cached mock-AI submissions, not uncached/live model throughput or a cloud capacity guarantee. Product preparation preserved users, memberships, issues and saved explanations; there were no container OOM kills or restarts.

Not yet verified: an authenticated OpenRouter inference with the owner's key, real-model factual quality, the intended cloud host's capacity, and its off-host backup/restore process. Public endpoint metadata was checked without sending issue data or a real key. Unrestricted SaaS signup still needs email/account-abuse hardening and self-service account recovery; billing, SSO and multiple API replicas are not implemented. A controlled invitation-only rollout is the supported starting point. No public deployment or release-image publication has been performed. Earlier phases below describe the original portfolio demo.

Work branch: `codex/recruiter-demo`. The pre-existing application edits and assessment are preserved in their own checkpoint commit.

## Phase 1: dependency and build foundation

Implemented: patched dependency graphs, aligned Prisma 7.10.1 packages, removed the unused shadcn CLI dependency and install-time skill synchronization, pinned Bun 1.3.14, and added CI. Next.js and its lint configuration now use 16.5.1. Production builds explicitly use the documented Webpack backend because this execution environment restricts Turbopack helper ports.

Audit: backend reports no advisories. Frontend has no high/critical advisories; two moderate minimatch advisories remain in ESLint tooling. They are not included in the production dependency installation, and untrusted lint patterns are not accepted by the application. Avoided a cross-major minimatch override that could break upstream tooling. CI enforces the high-severity gate; the tooling advisories remain visible in a full audit.

## Phase 2: public demo and authentication

Implemented: one-click demo API, a shared fictional read-only workspace, opaque server-managed sessions stored only as hashes in PostgreSQL, a same-origin HttpOnly cookie proxy, same-origin mutation checks, revocation and expiry, and one-use 30-second realtime tickets. Logout disconnects the current session's sockets; expiry also disconnects established sockets. Backend permission enforcement remains authoritative.

Demo mode rejects business-data writes and credential registration/login, and refuses to start with outbound email enabled. Notification read receipts belong to individual sessions, so one visitor cannot change another visitor's inbox state. Fictional fixtures are repeatable and chronological; the active SEV1 metric includes every non-resolved state.

Validation: ten real PostgreSQL/Redis/HTTP/Socket.IO integration tests, two redirect-boundary tests, both type checks, strict frontend lint, and production builds. Phase 1's remote GitHub CI passed. Integration tests are guarded to require an explicitly selected local `*_test` database and test Redis namespace.

## Phase 3: recruiter experience

Implemented: a public landing page, one-click entry, a guided checkout incident, Notifications with session-private read state, a real Team directory, debounced incident search, visible connection status, project case study, metadata, and error/404 recovery. Public auth pages explain demo access instead of presenting disabled registration flows. The existing workspace styling and development role preview for non-demo accounts are preserved.

Validation: the optimized production build passed a real Chromium journey at desktop and mobile sizes, covering demo entry, cookie boundaries, CSRF rejection, realtime connection, incident browsing/search, private inbox state, reload persistence, deep-link entry, logout, navigation, overflow, and recovery pages. No browser page exceptions were observed. Browser testing found and verified a fix for a logout/guard navigation race. Phase 2's GitHub CI also passed.

## Phase 4: release preparation

Implemented: standalone non-root frontend image, production Compose overlay, explicit migration/fictional seed ordering, dedicated-dataset protection, Redis no-eviction policy, bounded logs and database operations, optional Caddy HTTPS ingress, credential scrubbing, a shutdown deadline, and a CI job that boots the complete production stack and exercises it in Chromium. README, architecture, deployment/rollback/backup instructions, and screenshots describe the actual application and its limits.

Local production containers and browser checks passed. A backup was restored into a separate verification database and record counts matched the fictional workspace. Caddy configuration validation passed without network/certificate issuance. See [release verification](VALIDATION.md). The final remote workflow is checked after pushing this phase.

Public hosting has not been performed: a host/account, owned domain/DNS, independent production secrets, and external monitoring/backup configuration are still required. No cloud resources were created or billed.

## Phase 5: optional portfolio depth

The first correctness addition is implemented: conditional status/reopen writes and eligible-assignee checks, verified through a real responder workflow and competing-request test. A process-level shutdown regression also checks keepalive handling. The final backend suite has thirteen tests and 69 assertions.

Optional further additions remain deferred: isolated writable sandboxes, a transactional notification outbox, post-incident reviews, and external integrations. These are separate additions, not claims about the initial public read-only release.

## Incident explanations and small-server hosting

Implemented locally: “Explain this incident” with validated evidence IDs, a dedicated BullMQ worker, durable PostgreSQL results, stale-data detection, mock/failure providers, and a Groq adapter. Real model quality has not been evaluated; mocks and fake provider HTTP transports cover the automated checks.

Prepared a standalone self-hosted Dokploy profile using prebuilt images, private databases, one HTTPS origin, optional workers, bounded resources/logs/queues, smaller database pools, SQL dashboard aggregation, batched socket-session checks, AI generation budgets, and derived-record retention. Preparation preserves existing fixture timestamps and AI cache fingerprints instead of reseeding every release. See [the Dokploy guide](DOKPLOY.md).

Current local verification: forty backend tests, two frontend tests, type checks, strict frontend lint, production image builds, matching migrations/schema, and the full desktop/mobile and mock-AI browser journeys through a localhost Traefik HTTPS ingress under container resource limits. The combined steady-service memory ceiling with AI is 1,792 MiB; a 4 GB/2 vCPU host is the recommended starting target including Dokploy/OS overhead. These are functional checks, not a capacity benchmark. The release-image workflow is manual and has not been dispatched. No public deployment has been performed.

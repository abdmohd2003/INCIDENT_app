# Recruiter demo implementation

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

# Architecture and release boundaries

## Request and session lifecycle

Browser HTTP stays on the Next.js origin. Its route handler verifies the exact mutation origin, bounds request size, and forwards only known API resource paths to the configured internal service. The proxy credential is server-only. Persistent API credentials are removed from authentication responses and stored in HttpOnly, SameSite=Strict cookies, with Secure and the `__Host-` prefix in production.

The API issues 256-bit random opaque session tokens and stores SHA-256 hashes with expiry and user ownership in PostgreSQL. Each authenticated request checks the current database session and role. Logout deletes the current session and disconnects its sockets. Previous JWT-based browser sessions are intentionally unsupported.

Socket.IO uses one-use, 30-second Redis tickets acquired through the authenticated frontend. Ticket consumption checks the live database session. Established connections disconnect at expiry; current-instance logout disconnects immediately. A periodic check catches operator revocation and role changes. A shared adapter is required before scaling API replicas; the initial release uses one instance.

## Public demo boundary

The public demo is one shared fictional workspace. The API issues only VIEWER sessions, rejects incident mutations and credential login/registration, and refuses email-enabled startup. It is not tenant isolation and does not offer a writable sandbox.

Fixtures have fixed reserved IDs, `.example` email addresses, random inaccessible passwords, and chronological timestamps relative to seed time. Re-running updates those records without duplicating incidents. Seeding, new entry, and authenticated demo access reject a database containing unrelated users or incidents. This is an additional deployment guard, not a substitute for using a dedicated database. Operator changes inside reserved records are still trusted; do not import real data into them.

Notification read receipts are keyed by `(sessionId, notificationId)` and expire with the session. One visitor's read actions do not modify the fictional business records or another visitor's inbox state.

## Incident changes and realtime

Incident operations and their audit events share a PostgreSQL transaction. This prevents an incident write from committing without its corresponding timeline event. Status changes and reopening also condition the update on the previously observed state: competing requests produce one successful transition and a conflict rather than duplicate audit events. Assignment rejects viewers who cannot respond. Detail edits and reassignment still use last-write-wins semantics; versioned editing and visitor data isolation remain prerequisites for any public writable sandbox.

Socket events invalidate TanStack Query caches. On reconnect, the client refetches current incidents and dashboard data; Socket.IO is not an event replay log. A paused connection is visible, and manual refresh remains available.

## Background delivery

Assignment creates an in-app notification in the incident transaction. Optional email is queued afterward. BullMQ supplies retry/backoff and a stable notification-based job ID, but a queue failure after commit can lose that dispatch. SMTP success followed by a worker crash can also result in duplicate delivery. A transactional outbox and provider-aware idempotency are planned; no exactly-once guarantee is claimed. Email is disabled in the public demo.

## Runtime and deployment

Bun 1.3.14 is pinned for local packages, CI, and images. Prisma CLI/client/adapter use 7.10.1. Next.js 16.5.1 is built with Webpack and standalone output. The frontend runtime contains traced dependencies and assets, avoiding a runtime TypeScript config or development tooling install. Both application runtime images use a non-root user.

PostgreSQL and Redis use persistent private volumes. Redis explicitly uses `noeviction` in production. Migrations and fictional seeding run as successful one-shot prerequisites; they do not reset the database. API database connection/query timeouts and a shutdown deadline bound common dependency failures.

The optional Caddy ingress serves HTTPS for the app and forwards only Socket.IO on its second hostname. HTTP API access remains internal to the frontend proxy. Only the ingress publishes public ports; the existing service/data ports remain bound to loopback. Forwarded client IPs are trusted only when the operator enables the documented sanitizing ingress.

## Verification and remaining limits

The standalone [Dokploy profile](DOKPLOY.md) uses prebuilt images, bounded resources, private project-specific service aliases, optional email/AI workers, and one HTTPS origin for the interface and websocket endpoint. Its preparation job seeds only an empty database, preserving existing timestamps and cached explanations on later releases. See the guide for resource ceilings, provider budgets, record retention, local HTTPS checks, and the separate manual release-image workflow.

Automated checks cover real PostgreSQL/Redis session and permission behavior, ticket replay, socket expiry/logout, fixture isolation, and the production browser journey. CI also builds and boots the complete production Compose stack. These are functional release checks, not a penetration test, high-availability proof, or capacity benchmark.

Remaining limitations: one API instance, a shared fictional dataset, no public incident writes, no outbox, no paging/on-call engine, no post-incident review editor, and no configured public host/domain in this repository. Cloud credentials, DNS, off-host backup retention, and external uptime alerts are operator-owned deployment inputs.
# Private organization workspaces

Product mode supports one team in one workspace and separate customer organizations in separate workspaces. `WorkspaceMember` holds each user's role for that workspace. `User.role` remains for legacy data/demo fixtures and is not used to authorize product requests. Every session references an existing membership; removing it cascades session revocation. A workspace switch issues a new session and revokes the old one. The frontend proxy replaces the HttpOnly cookie, clears queries/sockets, and signals other tabs to reload.

The active workspace comes from the authenticated session, never a client-supplied body or header. Issues and notifications have workspace foreign keys and indexes. Service queries scope issue IDs, lists, comments, timelines, users, notifications, aggregate SQL and AI source loading. Foreign issue IDs return 404. Socket connections join only their authenticated workspace room; event publication targets that room. Database/Redis connections are private to the application network; this is application-enforced tenant isolation, not PostgreSQL row-level security or separate databases per customer.

Workspace admins manage email-bound, hashed, expiring single-use invitation links and scoped member roles. Registration can create a new private workspace or accept an invitation, including when ordinary signup is closed. Admin membership changes take a workspace row lock and recheck the acting admin inside the transaction; concurrent demotions cannot remove the last admin. Role changes revoke affected workspace sessions; removing/demoting a responder clears their assignments and records the acting admin on timeline events. An account removed from its last team can log in to a new empty workspace without regaining its former team's records. One account supports up to ten memberships; one workspace supports up to 100 members in the current small-host product.

OpenRouter uses a concrete configured model with schema requirements, no data-collecting provider routing, explicit token-price ceilings, no per-request charges and no tools/plugins/model fallbacks. Defaults permit $0 inference only. A provider may fall back to another eligible endpoint for the same selected model. Provider results still pass Zod and evidence-ID validation. Recognizable credentials are removed before evidence is queued, but redaction and JSON validation do not establish complete privacy or factual accuracy. Per-workspace reservations plus a global deployment cap bound accepted jobs; up to two transient attempts mean these quotas are not a dollar/token meter. Redis must retain limiter state; configure provider key spending limits as well.

`ai:check` reads public serving-endpoint metadata without inference. `ai:smoke` requires explicit `AI_LIVE_TEST=true` and makes one hosted request using fictional evidence. The public demo and writable product use separate databases/projects. The migration preserves earlier records in a legacy workspace; preparation refuses to start product mode against a marked fictional demo database. See [product setup](PRODUCT_SETUP.md).

GATE: OFF — the standalone Taste page gate was not active. The authenticated application was verified with Playwright and its existing design system.

# Private product verification

Verified locally on ARM64 Docker Desktop using Bun 1.3.14 and the production images, with a localhost HTTPS ingress and the small-server CPU/memory limits. All test records and credentials were synthetic. No public deployment, hosted inference request or release-image publication was performed.

| Check | Result |
| --- | --- |
| Backend regression | 73 tests passed; the final 14-test workspace suite also passed, including the added assignment/realtime regression (74 unique tests total) |
| Frontend | Two tests, TypeScript and strict ESLint passed |
| Ingress readiness | Three regression tests and the immediate-start product browser journey passed; journeys wait for the real landing page and BFF before interacting |
| Database | Six migrations applied; Prisma reports no schema difference |
| Private browser workflow | Signup, issue creation, notes, assignment, status, mock AI/cache/staleness, invitations, multiple workspaces, scoped roles, session rotation/revocation and CSRF checks passed |
| Public demo regression | Complete demo and mock-AI browser journeys passed |
| Responsive UI | Desktop, 1024px, 768px, 390px and 320px checks passed without horizontal overflow or page exceptions; desktop workspace and mobile team screenshots inspected |
| Bootstrap | Empty-database admin creation passed; repeat invocation refused to overwrite accounts |
| Isolation | Foreign IDs denied on issue reads/writes, comments, timelines, users, notifications and AI; lists/aggregates/realtime remain scoped under concurrent traffic |
| Preparation | Re-running preparation preserved users, memberships, issues, notes, events and saved explanations |
| Resource checks | No OOM kills or container restarts; the five application service ceilings total 1,792 MiB |
| OpenRouter metadata | Free candidate `meta/muse-ember-1.1:free` reported two healthy schema-capable endpoints at $0. No account key or issue data was sent |

## Bounded local load check

300 HTTPS requests with 20 concurrent clients across two synthetic organizations completed in 2.90 seconds, with zero failures and no cross-workspace data leaks. The workload exercised scoped issue lists, dashboard SQL aggregates, team lists and cached mock-AI submissions.

| Measurement | Local result |
| --- | ---: |
| Completed requests/second | 103.36 |
| Median latency | 199.1 ms |
| p95 latency | 284.8 ms |
| p99 latency | 302.3 ms |
| Maximum latency | 307.6 ms |

After the run the application services used about 465 MiB combined, plus about 49 MiB for the local test ingress. This is a post-run snapshot, not peak usage. The host also ran Docker Desktop and disposable regression databases. These figures do not establish cloud-host capacity, sustained throughput, performance of uncached/live AI, or an uptime guarantee. Repeat the load test on the intended host and measure backup restoration before a production launch.

## Remaining release work

Supply an OpenRouter key privately, run the metadata and explicit one-request live smoke checks, and review factual accuracy on representative issues. Account quotas and eligible privacy-filtered endpoints can change; a free model has no availability guarantee. Use an invitation-only rollout while email verification, account recovery and unrestricted-signup abuse controls are unfinished. Billing, SSO, paging integrations and multiple API replicas remain outside this implemented product foundation. Provision independent production secrets, real HTTPS ingress, external monitoring and off-host backups only when deployment is authorized.

Reproduce the application checks using [product setup](PRODUCT_SETUP.md), `scripts/product_browser_smoke.py`, `scripts/product_load.py`, the backend integration suite, and the GitHub verification workflow. Automated inference tests use deterministic mocks or fake outbound HTTP transports; they do not benchmark a real model.

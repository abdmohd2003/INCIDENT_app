# Tracelorn implementation phases

All changes are local until a separate push/deployment instruction. Existing private workspace data must be preserved. No fixture accounts are added by migrations, startup, or deployment scripts.

1. Daily usability: My Work queues, saved views, templates, readable references, tab-local draft recovery.
2. Completion: deadlines/reminders, owned subtasks, blockers, resolution reports, account controls.
3. Team efficiency: labels/services, issue relations, watchers/mentions, bounded attachments, import/export, simple automation and one integration.
4. AI assistance: user-reviewed issue drafts and evidence-linked resolution/handover drafts, using existing hosted provider limits.

Validation: migrations on disposable PostgreSQL, workspace/role integration tests, frontend type/lint/build checks, browser journeys for Admin/Responder/Viewer, and a bounded concurrent-request check. Live AI calls are optional; regression tests use mocks.

## Local test accounts

After migrating, run the compiled API script with explicit local opt-in:

```sh
docker compose --env-file .env.product.local -p tracelorn-product \
  -f docker-compose.yml -f docker-compose.production.yml -f docker-compose.ai-local.yml \
  exec -e LOCAL_TEST_USERS=true -e TEST_APP_ORIGIN=http://localhost:3001 \
  api bun dist/scripts/seed-local-users.js
```

This creates a separate `Local role testing` workspace with Admin, Responder, and Viewer memberships. Passwords are generated at execution and displayed once. Existing email accounts, workspaces, and passwords are never overwritten. The script refuses demo mode and missing local opt-in. Never run it on a public installation.

## Feature locations and limits

- **My Work**: assigned/unassigned/critical/active queues, deadline/service/label filters, personal views (up to 30) and admin-published team views. Existing Issues filters remain available.
- **Create issue**: built-in and workspace templates, drafts isolated by user/workspace in tab session storage, optional queued AI drafting. Drafts are never automatically submitted.
- **Issue → Plan and track**: deadlines, blockers, service, labels, owned tasks, resolution reports, relationships, watchers, and files. Outstanding tasks must be completed or removed before resolving. Files are download-only JSON transfers, at most 256 KB each, 10 per issue, 20 MB per workspace; small files are stored in PostgreSQL to avoid another required service. Large-file/object storage is a future extension.
- **Workspace tools**: admins manage templates, up to 20 creation-time assignment/label rules, up to 5 GitHub connections, and JSON imports (50 rows per request). Export includes the latest 1,000 issues/tasks/reports but excludes attachment bytes. Imports create new OPEN issues and return imported IDs; ownership, status history, and original IDs are not restored. a partial failure is explicitly reported. First matching eligible assignee wins; matching labels combine.
- **Insights**: overdue, blocked, unassigned, older-than-seven-day backlog, first status-change acknowledgement time, reopen event count, oldest issues, and workload. These metrics are workspace-scoped.
- **Account**: name, per-workspace notification preferences, password change, active sessions and remote revocation. Verification/recovery require SMTP; UI indicates when delivery is disabled. Tokens are hashed, expire in 30 minutes, and are single-use. Password recovery revokes the account's sessions.
- **AI assistance**: rough-note drafts share the existing worker, privacy routing, price ceilings, and workspace/global generation budgets. Resolution and handover drafts reuse a current saved explanation; no extra inference call is made for these. Drafts require review and never establish a verified fix or confirmed cause. Schema/citation checks do not establish factual correctness.
- The API checks due dates every minute and sends one in-app overdue reminder to eligible owners/creators, respecting notification preferences. No extra scheduler service is needed. Email remains opt-in; reminders themselves are in-app.

## GitHub intake

In Workspace tools, create a GitHub connection and copy the once-displayed secret. In the repository's webhook settings choose the returned public HTTPS URL, JSON content type, that secret, and Issues events. Only `issues.opened` creates a record; `ping` is accepted and other events are ignored. Signatures are checked against exact request bytes. Duplicate delivery IDs are retained for 30 days. The webhook does not synchronize status or comments back to GitHub.

Secrets are encrypted at rest with a key derived from `API_PROXY_SECRET`, which must be stable and at least 32 characters. Changing that value requires recreating GitHub connections. Connection lists never return secrets. The public frontend webhook proxy forwards no user session. There is no automatic external connection during setup or tests.

## Verification

The feature suite uses disposable local PostgreSQL/Redis, mock AI and a fake email sender. Run `tests/productivity.integration.test.ts` with the same integration-test environment as the existing backend suite. Browser coverage is `scripts/productivity_browser_smoke.py --base-url http://localhost:3102 --allow-write`; this refuses non-local hosts and requires `aiProvider=mock`. It creates synthetic accounts and records, so use a disposable stack. Artifacts default to `/tmp/tracelorn-productivity-browser`.

The local fixture script never runs during normal startup. Remove test accounts before any future public rollout; no deployment has been performed by this feature implementation.

## Local verification result

All four implementation phases are available in the local product. Verified with 91 backend tests, 2 frontend tests, 3 startup tests, frontend lint/type checks and production Docker builds. The final-image browser journey passed for Admin, Responder, and Viewer at 1440, 1024, 768, 390, and 320 pixels with no page errors. A separate 300-request check with 20 concurrent clients across two mock-AI workspaces had zero failures (local p95 about 1.1 seconds; not a hosting capacity guarantee). The generated role accounts were checked against the running product, and one fictional real OpenRouter issue draft reached READY.

A private database backup was created before additive local migrations. Existing product data was preserved. SMTP delivery and external GitHub delivery were not configured or sent; email logic used a fake sender, and GitHub signature/replay checks used synthetic requests. No deployment or GitHub push was performed. Credentials are generated locally and provided in chat, never committed.

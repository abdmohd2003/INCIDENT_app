# Incident Management frontend

Next.js 16.5.1, React, TanStack Query, and the existing component system. The public landing page leads to a fictional read-only workspace; `/about` explains the architecture and limitations.

Use Bun 1.3.14. Preserve any existing local environment file and add values from `.env.example`:

- `API_INTERNAL_URL`: server-to-server API base, including `/api/v1`.
- `API_PROXY_SECRET`: same private value as the API; never prefix it with `NEXT_PUBLIC_`.
- `APP_ORIGIN`: exact browser origin, used for mutation origin checks.
- `NEXT_PUBLIC_SOCKET_URL`: browser-visible API/socket origin; baked into production bundles.
- `NEXT_PUBLIC_REALTIME_ENABLED`: `true` unless intentionally testing manual refresh.

```sh
bun install --frozen-lockfile
bun run dev
```

Development uses port 3001. All browser HTTP goes to `/api/v1` on this frontend. The cookie proxy strips persistent credentials out of authentication responses and issues HttpOnly, SameSite=Strict cookies (Secure in production). One-use realtime tickets are acquired separately.

```sh
bun test tests
bun run typecheck
bun run lint --max-warnings=0
bun run build
```

The build explicitly uses the documented Webpack backend, avoiding the restricted Turbopack helper-port behavior seen in the development environment. The production Docker image uses Next.js standalone output and includes the traced runtime, public assets, and static chunks. It runs as the non-root Bun user.

For the full app and browser tests, see the [root README](../README.md) and [deployment guide](../docs/DEPLOYMENT.md).

# Performance assessment — 12 December 2026

The optimized build improves the dashboard and issue-detail page readiness, reduces transferred JavaScript, and improves the measured 20/50-client API mix. Results are **mixed**, not a universal speed increase: desktop Issues and mobile My Work became slower in this sample, and 100-client p95 latency increased. Treat this as preparation for a controlled staging deployment, not proof of unrestricted production capacity.

## Retained changes

- Replace the single fourteen-day Recharts chart with small HTML/CSS bars, keyboard-visible values and a data table. It still shows the same daily counts; a general charting runtime is no longer downloaded for this chart.
- Load workspace search and issue forms on first use. Once a form opens, keep its state so closing/reopening it preserves an in-flight AI draft.
- Fetch related-issue choices only when their section opens. The browser regression verifies both absence of the collapsed request and loading on expansion.
- Combine insights into four fresh, workspace-scoped database queries instead of nine. Regression tests cover empty workspaces, active/resolved scope, first acknowledgement, reopening and cross-workspace isolation. No aggregate or permission cache was added.

Proxy forwarding and session-join experiments were **rolled back** after inconsistent end-to-end results. Authentication and proxy behavior keep their previous implementation. Auxiliary measurement files preserve the experiments; the tables below use only the final retained build.

## Method and limits

- Local production Docker images, PostgreSQL 17, Redis 7, mock AI worker and HTTPS Traefik ingress. This is not a Next.js development-server test.
- The same two synthetic workspaces, 500 active issues each, bounded descriptions, one assigned issue and three tasks per workspace. Fixture fingerprints match before/after. No real-user database or OpenRouter key was used for load.
- Same resource ceilings throughout: API 384 MiB/0.75 CPU, frontend 384 MiB/0.75 CPU, PostgreSQL 512 MiB/0.5 CPU, Redis 256 MiB/0.25 CPU and AI worker 256 MiB/0.5 CPU. App memory ceilings total **1,792 MiB**. Test ingress has a separate 128 MiB/0.25 CPU ceiling.
- Docker VM: ARM64, 8 logical CPUs, approximately 7.75 GiB RAM. These per-container limits do not emulate an entire two-CPU cloud host or Dokploy's own resource usage. The user's ordinary local stack stayed running during both versions.
- API: eight operations, balanced across the two workspaces: issue list, dashboard, insights, members, saved views, issue work, cached AI POST and comments. Each response checks the expected fixture/workspace contents. Three 600-request runs at each concurrency; **5,400 measured requests per version**. Sixteen warm-up calls are excluded. Persistent TLS connections are reused per client thread; an initial new-connection-per-request pilot was excluded because it measured load-generator TLS overhead.
- API rate limits were raised to 100,000 requests/minute in the disposable benchmark only. This measures processing capacity, not the throughput permitted by normal production throttles (120 requests/minute per IP; login 5/minute by default). The middleware still ran. Production configuration keeps its normal limits.
- Browser: Chromium, desktop 1440×1000 and mobile viewport 390×844; seven hard navigations per route/cache/viewport, **140 per version**. Mobile is viewport emulation, not a low-end phone/CPU simulation. No artificial network or CPU throttling. Cold means a fresh browser context/cache, not a cold server/database. Warm reuses browser HTTP cache after an unmeasured preload.
- “Usable” waits for real route content (issue list/work row, dashboard statistics, detail tasks, or the landing heading), then two animation frames. The later network-idle wait is **not** included in that timing. FCP/LCP/TTFB/load event and raw samples are retained separately.
- JavaScript transfer is measured through network idle and **includes automatic route prefetches**, not just critical-path code. Browser resource timing includes its transfer overhead. Bytes below use decimal KB.
- These are bounded, read-heavy bursts, not a long soak, a concurrent-write capacity test, a public-network SLA, or a hosted-AI throughput/quality benchmark. Multiple trials overlap in range; small latency changes should not be treated as guaranteed speedups. No outlier was removed from the final runs.

## API stress comparison

Each value is the median of three run summaries; p95 is the median of their individual p95 values, not a pooled percentile.

| Concurrent requests | p50 before → after (ms) | p95 before → after (ms) | Requests/sec before → after | Failures before / after |
|---|---:|---:|---:|---:|
| 20 | 98.31 → 91.84 | 187.78 → 177.08 | 188.17 → 209.14 | 0 / 0 |
| 50 | 184.07 → 161.91 | 399.47 → 376.00 | 234.45 → 260.05 | 0 / 0 |
| 100 | 344.26 → 374.34 | 1135.03 → 1196.08 | 216.07 → 207.10 | 0 / 0 |

At 50 clients, throughput increased **10.9%**, p50 fell **12.0%**, and p95 fell **5.9%**. Insights' median at that concurrency fell from **253.15 to 192.77 ms (23.9%)**. At 100 clients, overall p95 increased **5.4%** and throughput decreased **4.2%**. The small-host configuration is not proven faster or suitable for an unrestricted 100-client workload. Keep a controlled rollout and measure the intended host before choosing a capacity target.

## Browser load comparison

Median milliseconds. Negative reduction means slower in this sample. The landing page had no targeted optimization; its small difference is normal run variation.

| Viewport | Page | Cache | Usable before → after (ms) | Reduction | FCP before → after (ms) | TTFB before → after (ms) | LCP before → after (ms) | JS before → after (KB) |
|---|---|---|---:|---:|---:|---:|---:|---:|
| desktop | home | cold | 190.7 → 194.5 | -2.0% | 116.0 → 112.0 | 18.5 → 19.4 | 200.0 → 200.0 | 270.5 → 270.9 |
| desktop | home | warm | 164.2 → 167.2 | -1.8% | 100.0 → 80.0 | 9.3 → 9.7 | 188.0 → 172.0 | 270.5 → 270.9 |
| desktop | work | cold | 340.5 → 341.1 | -0.2% | 240.0 → 236.0 | 18.4 → 19.2 | 240.0 → 236.0 | 574.0 → 418.3 |
| desktop | work | warm | 276.4 → 301.4 | -9.0% | 216.0 → 220.0 | 5.0 → 6.0 | 216.0 → 220.0 | 574.0 → 418.3 |
| desktop | issues | cold | 326.2 → 343.0 | -5.2% | 240.0 → 220.0 | 16.8 → 17.9 | 240.0 → 220.0 | 574.0 → 418.3 |
| desktop | issues | warm | 327.5 → 296.9 | 9.3% | 216.0 → 208.0 | 5.5 → 5.1 | 216.0 → 208.0 | 574.0 → 418.3 |
| desktop | dashboard | cold | 392.0 → 326.3 | 16.8% | 264.0 → 232.0 | 16.1 → 18.2 | 264.0 → 232.0 | 574.0 → 421.3 |
| desktop | dashboard | warm | 325.5 → 312.0 | 4.1% | 220.0 → 188.0 | 4.9 → 6.2 | 220.0 → 188.0 | 574.0 → 418.3 |
| desktop | detail | cold | 466.8 → 438.4 | 6.1% | 260.0 → 252.0 | 30.1 → 24.5 | 572.0 → 476.0 | 584.8 → 437.6 |
| desktop | detail | warm | 454.1 → 423.2 | 6.8% | 256.0 → 264.0 | 15.5 → 17.7 | 448.0 → 528.0 | 584.8 → 431.7 |
| mobile | home | cold | 179.7 → 175.6 | 2.3% | 108.0 → 108.0 | 17.3 → 17.6 | 192.0 → 184.0 | 270.5 → 270.9 |
| mobile | home | warm | 164.6 → 149.2 | 9.4% | 64.0 → 64.0 | 6.8 → 5.2 | 172.0 → 164.0 | 270.5 → 270.9 |
| mobile | work | cold | 275.8 → 309.5 | -12.2% | 220.0 → 220.0 | 16.4 → 17.5 | 220.0 → 220.0 | 399.3 → 366.6 |
| mobile | work | warm | 294.3 → 286.7 | 2.6% | 192.0 → 192.0 | 6.7 → 8.3 | 192.0 → 192.0 | 399.3 → 366.6 |
| mobile | issues | cold | 338.2 → 322.1 | 4.8% | 240.0 → 212.0 | 16.5 → 18.5 | 240.0 → 212.0 | 390.3 → 356.0 |
| mobile | issues | warm | 311.0 → 294.9 | 5.2% | 208.0 → 200.0 | 5.2 → 6.7 | 208.0 → 200.0 | 390.3 → 356.0 |
| mobile | dashboard | cold | 335.2 → 306.0 | 8.7% | 204.0 → 196.0 | 12.2 → 18.8 | 288.0 → 236.0 | 525.4 → 364.9 |
| mobile | dashboard | warm | 314.1 → 293.7 | 6.5% | 208.0 → 172.0 | 5.6 → 6.0 | 280.0 → 232.0 | 525.4 → 364.9 |
| mobile | detail | cold | 395.5 → 373.2 | 5.6% | 244.0 → 204.0 | 23.2 → 31.3 | 292.0 → 288.0 | 401.1 → 374.7 |
| mobile | detail | warm | 420.9 → 401.2 | 4.7% | 224.0 → 224.0 | 18.8 → 13.8 | 292.0 → 296.0 | 401.1 → 374.7 |

Desktop dashboard usable time fell **392.0 → 326.3 ms (16.8%)**; issue detail fell **466.8 → 438.4 ms (6.1%)**. Dashboard JS transfer fell **574.0 → 421.3 KB (26.6%)**. Desktop Issues usable time increased **326.2 → 343.0 ms (5.2%)**, while its FCP improved **240 → 220 ms**. Mobile My Work increased **275.8 → 309.5 ms (12.2%)** despite lower transferred code. These regressions remain visible in the report; the app is not described as faster everywhere.

## Verification and deployment boundary

- 92 backend tests, 2 frontend tests, 3 Python readiness tests passed; backend/frontend TypeScript, frontend lint and production Docker builds passed.
- Browser journeys passed Admin/Responder/Viewer permissions at widths 1440, 1024, 768, 390 and 320. Added coverage for lazy search/create/edit dialogs, form-draft recovery, resuming queued AI drafts after closing/reopening the form, deferred related-issue choices, chart bars/table, session cookie protections, origin rejection and logout. No page errors in the final journeys or the 280 final timing navigations.
- All five benchmark services remained healthy with **zero recorded OOM kills and zero container restarts**. Limits are unchanged. The after-test RAM snapshot is in [runtime evidence](performance/2026-12-12/runtime.json); it is not a peak-memory comparison.
- A custom-format PostgreSQL backup was restored into a separate disposable database. Content hashes matched for users, workspaces, memberships, issues, comments/events, tasks, attachments, views and saved AI explanations. See [restore evidence](performance/2026-12-12/restore.json). This tests the local restoration method, not a future cloud backup destination or disaster recovery time.
- The disposable benchmark containers, database/Redis volumes and test ingress network were removed after saving evidence. Before/after image tags remain available locally for reproduction.
- The normal local product API/frontend were rebuilt and restarted. Existing user/workspace/membership/issue/comment/attachment counts were preserved, and OpenRouter remains configured. A fresh private local backup is kept outside the repository. No live AI inference was used for this performance task.
- [Product deployment instructions](DEPLOY_PRODUCT.md) and [production environment template](../docker/product.production.env.example) are prepared. No source was pushed, no image-publication workflow was dispatched, and no public deployment occurred. Publish reviewed images and verify DNS/TLS, cloud-host capacity, off-host backup restoration and live AI before inviting real users.

## Evidence and reproduction

[Final API before](performance/2026-12-12/before-load.json), [final API after](performance/2026-12-12/after-load.json), [browser before](performance/2026-12-12/before-browser.json), [browser after](performance/2026-12-12/after-browser.json), [browser regression](performance/2026-12-12/browser-regression.json), [image IDs/runtime](performance/2026-12-12/runtime.json).

The measured source includes uncommitted feature work on the existing Git HEAD. The image IDs identify the measured builds; this is not a claim about an already published release commit. Earlier persistent-connection baseline and discarded proxy/auth experiments are saved as auxiliary `initial-baseline`, `intermediate`, `streaming` and `buffered` JSON files in the same evidence directory. They are not substituted into the final tables.

Use a **separate disposable** stack from [Dokploy local verification](DOKPLOY.md#local-verification-without-deployment), with mock AI, `DEMO_MODE=false`, `REGISTRATION_ENABLED=true`, the stated test-only request limits and identical image/resource settings. Build/pin the before image first; never rebuild its tag from modified source. Retain that image or the corresponding reviewed source revision to reproduce a before run. Do not benchmark the user's actual workspace or use real provider keys.

Example using that guide's HTTPS port 13443, an installed Python/Playwright environment, and a new private state path:

```sh
python scripts/performance_benchmark.py --help
python scripts/performance_benchmark.py setup --allow-write --issues 500 \
  --base-url https://localhost:13443 --state /tmp/tracelorn-performance-state.json
python scripts/performance_benchmark.py load --label before \
  --base-url https://localhost:13443 --state /tmp/tracelorn-performance-state.json \
  --requests 600 --clients 20 50 100 --repeats 3 --report /tmp/before-load.json
python scripts/performance_benchmark.py browser --label before \
  --base-url https://localhost:13443 --state /tmp/tracelorn-performance-state.json \
  --samples 7 --report /tmp/before-browser.json
```

Replace only the image references with the optimized images, restart and wait for health, then run the same load/browser commands with `--label after` and separate report paths. Preserve the same state, fixtures, limits and warm-up procedure. Do not build images, run another benchmark, or otherwise add heavy background work while collecting timing samples. The state contains synthetic session credentials: keep it owner-only and outside Git. Sessions last one hour; for a longer experiment refresh the synthetic sessions without changing fixture IDs. Remove only the disposable test project's containers/volumes afterward; preserve product volumes.

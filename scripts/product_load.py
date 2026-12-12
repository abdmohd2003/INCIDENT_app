"""Bounded localhost load check using synthetic workspaces and cached mock AI."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import json
import math
from pathlib import Path
import ssl
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse
import uuid


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="https://localhost:13443")
    parser.add_argument("--requests", type=int, default=300)
    parser.add_argument("--concurrency", type=int, default=20)
    parser.add_argument("--report", default="/tmp/tracelorn-product-load.json")
    parser.add_argument("--allow-write", action="store_true")
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    if not args.allow_write or urlparse(base).hostname not in ("localhost", "127.0.0.1"):
        raise ValueError("Use a dedicated localhost product stack and --allow-write; this creates synthetic data.")
    if not 1 <= args.requests <= 2000 or not 1 <= args.concurrency <= 100:
        raise ValueError("Use 1–2000 requests and 1–100 concurrent clients.")
    tls = ssl._create_unverified_context()  # Hostname is restricted to localhost above.

    def request(path, cookie=None, method="GET", data=None):
        headers = {"Content-Type": "application/json", "Origin": base}
        if cookie:
            headers["Cookie"] = cookie
        req = urllib.request.Request(base + "/api/v1" + path, method=method, headers=headers,
                                     data=json.dumps(data).encode() if data is not None else None)
        with urllib.request.urlopen(req, context=tls, timeout=15) as response:
            return json.load(response), response.headers.get("Set-Cookie")

    config, _ = request("/auth/config")
    assert not config["demoEnabled"] and config["registrationEnabled"], "Use a disposable product stack with signup enabled."
    accounts = []
    stamp = uuid.uuid4().hex
    for index in range(2):
        account, cookie = request("/auth/register", method="POST", data={"name": f"Load test {index}", "email": f"load-{stamp}-{index}@example.invalid", "password": "synthetic-load-password-12345", "workspaceName": f"Load test organization {index}"})
        cookie = cookie.split(";", 1)[0]
        issue, _ = request("/incidents", cookie, "POST", {"title": f"Synthetic issue {index}", "description": "Fictional load test; no real customer data."})
        state, _ = request(f"/incidents/{issue['id']}/explanation", cookie)
        assert state["provider"] == "mock", "Load tests must not use a real AI provider."
        request(f"/incidents/{issue['id']}/explanation", cookie, "POST")
        for _ in range(100):
            state, _ = request(f"/incidents/{issue['id']}/explanation", cookie)
            if state["status"] == "ready":
                break
            time.sleep(0.1)
        assert state["status"] == "ready", "Warm the cached mock explanation before load."
        accounts.append({"cookie": cookie, "workspace": account["workspace"]["id"], "user": account["user"]["id"], "issue": issue["id"]})

    def perform(index):
        account = accounts[index % 2]
        started = time.perf_counter()
        try:
            operation = (index // 2) % 7
            if operation == 0:
                data, _ = request("/incidents?limit=100", account["cookie"])
                assert data["data"] and all(item["workspaceId"] == account["workspace"] for item in data["data"])
            elif operation == 1:
                data, _ = request("/incidents/stats", account["cookie"])
                assert data["active"] == 1 and all(item["workspaceId"] == account["workspace"] for item in data["topActive"])
            elif operation == 2:
                data, _ = request("/users", account["cookie"])
                assert [item["id"] for item in data["users"]] == [account["user"]]
            elif operation == 3:
                data, _ = request(f"/incidents/{account['issue']}/explanation", account["cookie"], "POST")
                assert data["cached"], "Load must reuse saved explanations."
            elif operation == 4:
                data, _ = request("/productivity/insights", account["cookie"])
                assert data["unassigned"] == 1 and sum(item["count"] for item in data["workload"]) == 1
            elif operation == 5:
                data, _ = request("/productivity/views", account["cookie"])
                assert data["views"] == []
            else:
                data, _ = request(f"/incidents/{account['issue']}/work", account["cookie"])
                assert data["tasks"] == [] and data["attachments"] == [] and not data["watching"]

            return (time.perf_counter() - started) * 1000, None
        except urllib.error.HTTPError as error:
            return (time.perf_counter() - started) * 1000, f"HTTP {error.code}"
        except Exception as error:
            return (time.perf_counter() - started) * 1000, type(error).__name__

    started = time.perf_counter()
    with ThreadPoolExecutor(max_workers=args.concurrency) as executor:
        results = list(executor.map(perform, range(args.requests)))
    elapsed = time.perf_counter() - started
    latencies = sorted(item[0] for item in results)
    failures = [error for _, error in results if error]
    percentile = lambda value: round(latencies[max(0, math.ceil(len(latencies) * value) - 1)], 1)
    report = {"result": "passed" if not failures else "failed", "requests": args.requests, "concurrency": args.concurrency,
              "elapsed_seconds": round(elapsed, 2), "requests_per_second": round(args.requests / elapsed, 2),
              "latency_ms": {"p50": percentile(0.5), "p95": percentile(0.95), "p99": percentile(0.99), "max": round(max(latencies), 1)},
              "failures": len(failures), "failure_types": sorted(set(failures)), "organizations": 2,
              "workload": ["scoped issue lists", "dashboard SQL aggregates", "team lists", "cached mock-AI submissions", "workspace insights", "saved views", "issue work"],
              "limits": "Local test environment; not a hosted capacity guarantee or live-AI load test."}
    target = Path(args.report)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(report, indent=2) + "\n")
    print(json.dumps(report, indent=2))
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()

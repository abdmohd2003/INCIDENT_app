"""Verify the real local mock-AI flow; use only a dedicated fictional demo."""
import argparse
import json
import time
from urllib.parse import urlparse
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from browser_readiness import wait_for_app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://localhost:3001")
    parser.add_argument("--artifacts", default="/tmp/tracelorn-ai-browser")
    parser.add_argument("--incident-id", default="c000000000000000000000101", help="Choose an unexplained fictional incident to exercise a fresh generation")
    parser.add_argument("--ignore-https-errors", action="store_true", help="Allow a self-signed localhost test certificate")
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    if args.ignore_https_errors and urlparse(base).hostname not in ("localhost", "127.0.0.1"):
        raise ValueError("Self-signed certificate bypass is restricted to localhost tests")
    artifacts = Path(args.artifacts)
    artifacts.mkdir(parents=True, exist_ok=True)
    incident_id = args.incident_id
    path = f"/api/v1/incidents/{incident_id}/explanation"

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            context = browser.new_context(viewport={"width": 1440, "height": 1000}, reduced_motion="reduce", ignore_https_errors=args.ignore_https_errors)
            page = context.new_page()
            errors = []
            posts = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on("request", lambda request: posts.append(request.url) if request.method == "POST" and request.url.endswith(path) else None)
            wait_for_app(context.request, base, expected_demo=True)
            page.goto(base)
            page.wait_for_load_state("networkidle")
            page.get_by_role("button", name="Explore demo", exact=True).click()
            page.wait_for_url("**/dashboard")
            page.goto(f"{base}/incidents/{incident_id}")
            page.wait_for_load_state("networkidle")
            panel = page.get_by_role("region", name="Issue explained")
            expect(panel.get_by_text("Mock preview", exact=True)).to_be_visible()
            initial = page.request.get(base + path).json()
            assert initial["enabled"] and initial["provider"] == "mock" and initial["workerAvailable"], "Run the mock AI Compose overlay first"
            assert initial["status"] not in ("queued", "processing", "failed"), "Wait for pending jobs, or restore the success scenario first"
            generated = initial["status"] != "ready" or initial["stale"]
            if generated:
                button = panel.get_by_role("button", name="Update explanation" if initial["stale"] else "Explain this issue", exact=True)
                button.focus()
                with page.expect_response(lambda response: response.url.endswith(path) and response.request.method == "POST") as submitted:
                    button.press("Enter")
                assert submitted.value.status in (200, 202)
                requested_id = submitted.value.json()["id"]
                deadline = time.monotonic() + 20
                while True:
                    current = page.request.get(base + path).json()
                    if (current.get("record") or {}).get("id") == requested_id and current["status"] == "ready" and not current["stale"]:
                        break
                    assert time.monotonic() < deadline, current
                    time.sleep(0.25)
            expect(panel.get_by_role("heading", name="What happened", exact=True)).to_be_visible(timeout=20000)
            expect(panel.get_by_text("Sample result", exact=False)).to_be_visible()
            expect(panel.get_by_role("heading", name="What is still unknown", exact=True)).to_be_visible()
            saved = page.request.get(base + path).json()
            assert saved["status"] == "ready" and not saved["stale"]
            assert saved["record"]["result"]["explanation"]["summary"]["evidenceIds"] == ["incident"]
            assert len(posts) == (1 if generated else 0)

            evidence_link = panel.get_by_role("link", name="Issue context", exact=True).first
            evidence_link.click()
            assert page.url.endswith("#incident-context")
            expect(page.locator("#incident-context")).to_be_in_viewport()
            panel.locator("summary").click()
            expect(panel.get_by_text("View the source excerpts", exact=True)).to_be_visible()
            page.evaluate("window.scrollTo(0, 0)")
            page.screenshot(path=str(artifacts / "explanation-desktop.png"), full_page=True)

            post_count = len(posts)
            page.reload()
            page.wait_for_load_state("networkidle")
            expect(panel.get_by_role("heading", name="What happened", exact=True)).to_be_visible()
            assert len(posts) == post_count, "Reload must read saved output, not generate again"
            assert page.request.get(base + path).json()["record"]["id"] == saved["record"]["id"]

            # These use the real proxy, cookie and origin checks, not intercepted responses.
            assert page.request.post(base + path, headers={"Origin": "https://untrusted.example"}).status == 403
            assert page.request.post(base + path).status == 403
            assert page.request.patch(f"{base}/api/v1/incidents/{incident_id}/status", headers={"Origin": base}, data={"status": "OPEN"}).status == 403
            cached = page.request.post(base + path, headers={"Origin": base})
            assert cached.status == 200 and cached.json()["cached"]

            # UI-only fixtures exercise terminal errors and stale-result presentation.
            def show_fixture(payload):
                page.route("**" + path, lambda route: route.fulfill(status=200, json=payload))
                page.reload()
                page.wait_for_load_state("networkidle")

            stale = {**saved, "stale": True}
            show_fixture(stale)
            expect(panel.get_by_role("button", name="Update explanation", exact=True)).to_be_enabled()
            expect(panel.get_by_text("The issue has changed.", exact=False)).to_be_visible()
            page.unroute("**" + path)

            failed = {**saved, "status": "failed", "record": {**saved["record"], "result": None, "errorCode": "AI_TIMEOUT", "errorMessage": "The explanation took too long. Try again in a moment."}}
            show_fixture(failed)
            expect(panel.get_by_role("alert")).to_have_text("The explanation took too long. Try again in a moment.")
            expect(panel.get_by_role("button", name="Try explanation again", exact=True)).to_be_enabled()
            page.unroute("**" + path)

            offline = {**saved, "status": "idle", "workerAvailable": False, "record": None}
            show_fixture(offline)
            expect(panel.get_by_role("button", name="Explain this issue", exact=True)).to_be_disabled()
            expect(panel.get_by_text("The explanation worker is offline.", exact=False)).to_be_visible()
            page.unroute("**" + path)

            page.reload()
            page.wait_for_load_state("networkidle")
            expect(panel.get_by_role("heading", name="What happened", exact=True)).to_be_visible()
            for width in [1024, 768, 390, 320]:
                page.set_viewport_size({"width": width, "height": 900})
                panel.scroll_into_view_if_needed()
                assert page.evaluate("document.documentElement.scrollWidth <= window.innerWidth"), f"Horizontal overflow at {width}px"
            page.set_viewport_size({"width": 390, "height": 844})
            page.evaluate("window.scrollTo(0, 0)")
            page.screenshot(path=str(artifacts / "explanation-mobile.png"), full_page=True)
            assert not errors, errors
            context.close()

            anonymous = browser.new_context(ignore_https_errors=args.ignore_https_errors)
            assert anonymous.request.get(base + path).status == 401
            anonymous.close()
            print(json.dumps({"result": "passed", "generated_with_real_mock_worker": generated, "checks": ["mock labelling", "saved results", "evidence links", "reload cache", "CSRF and session boundaries", "demo write protection", "stale/error/offline UI fixtures", "responsive widths 1440/1024/768/390/320", "no page errors"], "artifacts": str(artifacts)}))
        finally:
            browser.close()


if __name__ == "__main__":
    main()

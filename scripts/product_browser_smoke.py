"""Exercise writable private workspaces on a disposable localhost product stack."""
import argparse
import json
import re
import time
import uuid
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
from browser_readiness import wait_for_app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="https://localhost:13443")
    parser.add_argument("--artifacts", default="/tmp/tracelorn-product-browser")
    parser.add_argument("--allow-write", action="store_true", help="Create synthetic accounts, workspaces and issues in a dedicated local stack")
    args = parser.parse_args()
    base = args.base_url.rstrip("/")
    if not args.allow_write or urlparse(base).hostname not in ("localhost", "127.0.0.1"):
        raise ValueError("This writes test records. Use a dedicated localhost stack and --allow-write.")
    artifacts = Path(args.artifacts)
    artifacts.mkdir(parents=True, exist_ok=True)
    stamp = uuid.uuid4().hex[:10]
    email_a = f"northstar-{stamp}@example.invalid"
    email_b = f"harbor-{stamp}@example.invalid"
    password = "synthetic-browser-password-12345"
    errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        try:
            context_a = browser.new_context(viewport={"width": 1440, "height": 1000}, reduced_motion="reduce", ignore_https_errors=True)
            context_b = browser.new_context(viewport={"width": 1440, "height": 1000}, reduced_motion="reduce", ignore_https_errors=True)
            a, b = context_a.new_page(), context_b.new_page()
            for page in (a, b):
                page.on("pageerror", lambda error: errors.append(str(error)))
            config = wait_for_app(context_a.request, base, expected_demo=False)
            assert config["registrationEnabled"], "Use a disposable product stack with signup enabled."
            a.goto(base)
            a.wait_for_load_state("networkidle")
            a.get_by_role("button", name="Create your workspace", exact=True).first.click()
            a.wait_for_url("**/register")
            a.get_by_label("Name", exact=True).fill("Northstar operator")
            a.get_by_label("Email", exact=True).fill(email_a)
            a.get_by_label("Password", exact=True).fill(password)
            a.get_by_label("Confirm password", exact=True).fill(password)
            a.get_by_role("button", name="Create account", exact=True).click()
            a.wait_for_url("**/dashboard")
            a.wait_for_load_state("networkidle")
            session_a = a.request.get(base + "/api/v1/auth/session").json()
            workspace_a = session_a["workspace"]["id"]
            assert session_a["user"]["role"] == "ADMIN" and "token" not in session_a
            cookie = next(item for item in context_a.cookies() if "incident-session" in item["name"])
            assert cookie["httpOnly"] and cookie["secure"] and cookie["sameSite"] == "Strict"
            assert "incident-session" not in a.evaluate("document.cookie")
            expect(a.get_by_text("No issues have been recorded yet.", exact=False)).to_be_visible()

            def create_issue(page, title):
                page.goto(base + "/incidents")
                page.wait_for_load_state("networkidle")
                page.get_by_role("button", name="Create issue", exact=True).click()
                dialog = page.get_by_role("dialog")
                dialog.get_by_label("Title", exact=False).fill(title)
                dialog.get_by_label("Description", exact=True).fill("Fictional browser test: checkout errors reached 18%. Cause not confirmed; no recovery recorded.")
                dialog.get_by_label("Severity", exact=True).select_option("SEV2")
                dialog.get_by_role("button", name="Create issue", exact=True).click()
                expect(dialog).not_to_be_visible()
                page.get_by_role("link", name=re.compile("^" + re.escape(title))).first.click()
                page.wait_for_url(re.compile(r"/incidents/c[a-z0-9]+$"))
                page.wait_for_load_state("networkidle")
                return page.url.rsplit("/", 1)[1]

            issue_a = create_issue(a, f"Northstar checkout {stamp}")
            panel = a.get_by_role("region", name="Issue explained")
            assert a.request.get(f"{base}/api/v1/incidents/{issue_a}/explanation").json()["provider"] == "mock", "Do not run this journey against live AI."
            panel.get_by_role("button", name="Explain this issue", exact=True).click()
            expect(panel.get_by_role("heading", name="What happened", exact=True)).to_be_visible(timeout=20000)
            saved = a.request.get(f"{base}/api/v1/incidents/{issue_a}/explanation").json()
            a.reload(); a.wait_for_load_state("networkidle")
            assert a.request.get(f"{base}/api/v1/incidents/{issue_a}/explanation").json()["record"]["id"] == saved["record"]["id"]
            a.get_by_label("Add a comment", exact=True).fill("Fictional investigation note: checking the release; no root cause confirmed.")
            a.get_by_role("button", name="Add comment", exact=True).click()
            expect(a.get_by_text("Fictional investigation note:", exact=False)).to_be_visible()
            panel.get_by_role("button", name="Check for changes", exact=True).click()
            expect(panel.get_by_role("button", name="Update explanation", exact=True)).to_be_visible()
            panel.get_by_role("button", name="Update explanation", exact=True).click()
            deadline = time.monotonic() + 20
            while True:
                current = a.request.get(f"{base}/api/v1/incidents/{issue_a}/explanation").json()
                if current["status"] == "ready" and not current["stale"] and current["record"]["id"] != saved["record"]["id"]:
                    break
                assert time.monotonic() < deadline, "Updated explanation did not become ready"
                time.sleep(0.2)
            expect(panel.get_by_role("heading", name="What happened", exact=True)).to_be_visible(timeout=20000)
            a.get_by_label("Assign issue to a user").select_option(session_a["user"]["id"])
            a.get_by_role("button", name="Move to Investigating", exact=True).click()
            expect(a.get_by_role("button", name="Move to Mitigating", exact=True)).to_be_visible()
            a.screenshot(path=str(artifacts / "issue-desktop.png"), full_page=True)

            a.goto(base + "/settings/team"); a.wait_for_load_state("networkidle")
            a.get_by_label("Teammate’s email", exact=True).fill(email_b)
            a.get_by_role("combobox", name="Invitation access").select_option("RESPONDER")
            a.get_by_role("button", name="Create invitation", exact=True).click()
            link = a.get_by_label("Private invitation link — copy it now", exact=True)
            expect(link).to_be_visible()
            invitation = link.input_value()
            assert "#" in invitation and "?" not in invitation
            b.goto(invitation); b.wait_for_load_state("networkidle")
            b.get_by_role("button", name="Create an account with this invitation", exact=True).click()
            b.get_by_label("Name", exact=True).fill("Harbor teammate")
            b.get_by_label("Invited email address", exact=True).fill(email_b)
            b.get_by_label("Password", exact=True).fill(password)
            b.get_by_role("button", name="Create account and join", exact=True).click()
            b.wait_for_url("**/dashboard"); b.wait_for_load_state("networkidle")
            session_b = b.request.get(base + "/api/v1/auth/session").json()
            assert session_b["workspace"]["id"] == workspace_a and session_b["user"]["role"] == "RESPONDER"

            b.goto(base + "/settings/workspaces"); b.wait_for_load_state("networkidle")
            b.get_by_label("Workspace name", exact=True).fill(f"Harbor operations {stamp}")
            b.get_by_role("button", name="Create workspace", exact=True).click()
            b.wait_for_url("**/dashboard"); b.wait_for_load_state("networkidle")
            workspace_b = b.request.get(base + "/api/v1/auth/session").json()["workspace"]["id"]
            assert workspace_b != workspace_a
            expect(b.get_by_text("No issues have been recorded yet.", exact=False)).to_be_visible()
            issue_b = create_issue(b, f"Harbor private issue {stamp}")
            assert a.request.get(f"{base}/api/v1/incidents/{issue_b}").status == 404
            assert b.request.get(f"{base}/api/v1/incidents/{issue_a}/explanation").status == 404
            assert a.request.post(f"{base}/api/v1/workspaces/{workspace_b}/switch", headers={"Origin": base}).status == 403
            assert a.request.post(base + "/api/v1/workspaces", headers={"Origin": "https://untrusted.example"}, data={"name": "Denied"}).status == 403

            old_cookie = next(item["value"] for item in context_b.cookies() if "incident-session" in item["name"])
            b.goto(base + "/settings/workspaces"); b.wait_for_load_state("networkidle")
            b.get_by_role("button", name="Open workspace", exact=True).click()
            b.wait_for_url("**/dashboard"); b.wait_for_load_state("networkidle")
            new_cookie = next(item["value"] for item in context_b.cookies() if "incident-session" in item["name"])
            assert old_cookie != new_cookie
            assert b.request.get(base + "/api/v1/auth/session").json()["user"]["role"] == "RESPONDER"
            b.goto(base + "/settings/team"); b.wait_for_load_state("networkidle")
            expect(b.get_by_role("heading", name="Invite a teammate", exact=True)).to_have_count(0)

            a.reload(); a.wait_for_load_state("networkidle")
            a.get_by_role("combobox", name="Role for Harbor teammate", exact=True).select_option("VIEWER")
            a.get_by_role("button", name="Save role", exact=True).click()
            expect(a.get_by_role("combobox", name="Role for Harbor teammate", exact=True)).to_have_value("VIEWER")
            b.goto(base + "/incidents"); b.wait_for_url("**/login?**")
            b.get_by_label("Email", exact=True).fill(email_b); b.get_by_label("Password", exact=True).fill(password)
            b.get_by_role("button", name="Sign in", exact=True).click()
            b.wait_for_url("**/incidents"); b.wait_for_load_state("networkidle")
            assert b.request.get(base + "/api/v1/auth/session").json()["user"]["role"] == "VIEWER"
            expect(b.get_by_role("button", name="Create issue", exact=True)).to_have_count(0)
            assert b.request.post(base + "/api/v1/incidents", headers={"Origin": base}, data={"title": "Denied viewer write"}).status == 403

            # Responsive checks on real private-workspace screens, including narrow widths.
            for width in (1440, 1024, 768, 390, 320):
                a.set_viewport_size({"width": width, "height": 900})
                for route in ("/settings/team", "/settings/workspaces", f"/incidents/{issue_a}"):
                    a.goto(base + route); a.wait_for_load_state("networkidle")
                    assert a.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1"), (width, route)
                if width in (1440, 390):
                    a.goto(base + "/settings/workspaces"); a.wait_for_load_state("networkidle")
                    a.screenshot(path=str(artifacts / f"workspaces-{width}.png"), full_page=True)
            a.set_viewport_size({"width": 390, "height": 844})
            a.get_by_role("button", name="Open navigation", exact=True).click()
            expect(a.locator("#mobile-workspace-navigation")).to_be_visible()
            a.locator("#mobile-workspace-navigation").get_by_role("link", name="Team", exact=True).click()
            expect(a.get_by_role("heading", name="Team", exact=True)).to_be_visible()
            a.screenshot(path=str(artifacts / "team-mobile.png"), full_page=True)
            assert not errors, errors
            report = {"result": "passed", "checks": ["product signup", "private admin workspace", "secure HttpOnly cookie", "no token in browser responses", "create issue", "comments", "assignment", "status transition", "queued mock AI", "cached answer", "stale answer refresh", "email-bound invitation signup", "workspace creation and switching", "session rotation", "cross-organization denial", "CSRF rejection", "workspace roles", "role change revokes session", "viewer writes denied", "five responsive widths", "mobile navigation", "no page exceptions"], "artifacts": str(artifacts)}
            (artifacts / "report.json").write_text(json.dumps(report, indent=2) + "\n")
            print(json.dumps(report, indent=2))
        except Exception:
            for index, context in enumerate(browser.contexts):
                for number, page in enumerate(context.pages):
                    if not page.is_closed():
                        try:
                            page.screenshot(path=str(artifacts / f"failure-{index}-{number}.png"), full_page=True, timeout=5000)
                            (artifacts / f"failure-{index}-{number}.html").write_text(page.content())
                        except Exception:
                            pass  # Diagnostics must not replace the original test failure.
            (artifacts / "page-errors.json").write_text(json.dumps(errors, indent=2))
            raise
        finally:
            browser.close()


if __name__ == "__main__":
    main()

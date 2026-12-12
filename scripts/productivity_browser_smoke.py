"""Exercise phased productivity features with synthetic users on a local mock-AI stack."""
import argparse
import json
import re
import time
import uuid
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect
from browser_readiness import wait_for_app


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--base-url', default='http://localhost:3102')
    parser.add_argument('--allow-write', action='store_true')
    parser.add_argument('--artifacts', default='/tmp/tracelorn-productivity-browser')
    args = parser.parse_args()
    base = args.base_url.rstrip('/')
    if not args.allow_write or urlparse(base).hostname not in ('localhost', '127.0.0.1'):
        raise ValueError('Use a disposable localhost stack and --allow-write.')
    artifacts = Path(args.artifacts); artifacts.mkdir(parents=True, exist_ok=True)
    stamp = uuid.uuid4().hex[:8]
    password = 'synthetic-productivity-password-12345'
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        contexts = [browser.new_context(viewport={'width': 1440, 'height': 1000}, ignore_https_errors=True, reduced_motion='reduce') for _ in range(3)]
        for context in contexts:
            context.set_default_navigation_timeout(60000)
        pages = [c.new_page() for c in contexts]
        for page in pages:
            page.on('pageerror', lambda error: errors.append(str(error)))
        try:
            config = wait_for_app(contexts[0].request, base, expected_demo=False)
            assert config.get("aiProvider") == "mock", "Use mocked AI for this browser test."
            def api(index, path, method='GET', data=None, status=200):
                response = contexts[index].request.fetch(base + '/api/v1' + path, method=method, headers={'Origin': base}, data=data)
                assert response.status == status, f'{method} {path}: {response.status} {response.text()[:500]}'
                return response.json()
            accounts = []
            accounts.append(api(0, '/auth/register', 'POST', {'name': 'Browser Admin', 'email': f'phase-admin-{stamp}@example.invalid', 'password': password, 'workspaceName': 'Productivity browser test'}, 201))
            for index, role in [(1, 'RESPONDER'), (2, 'VIEWER')]:
                email = f'phase-{role.lower()}-{stamp}@example.invalid'
                invitation = api(0, '/workspaces/invitations', 'POST', {'email': email, 'role': role}, 201)
                accounts.append(api(index, '/auth/register', 'POST', {'name': f'Browser {role.title()}', 'email': email, 'password': password, 'inviteToken': invitation['joinPath'].split('#')[1]}, 201))
            assert all('token' not in account for account in accounts), 'BFF leaked a bearer token'
            cookie = next(c for c in contexts[0].cookies() if c['name'].endswith('incident-session'))
            assert cookie['httpOnly'] and cookie['sameSite'] == 'Strict'
            if base.startswith('https:'): assert cookie['secure']
            denied = contexts[0].request.post(base + '/api/v1/incidents', headers={'Origin': 'https://untrusted.example'}, data={'title': 'Must not create'})
            assert denied.status == 403
            assert contexts[0].request.get(base + '/api/v1/unlisted').status == 404
            forwarded = contexts[0].request.get(base + '/api/v1/incidents')
            assert forwarded.status == 200 and forwarded.headers['cache-control'] == 'no-store' and forwarded.headers['x-content-type-options'] == 'nosniff'
            admin, responder, viewer = pages
            admin.goto(base + '/incidents'); admin.wait_for_load_state('networkidle')
            admin.keyboard.press('Control+k')
            expect(admin.get_by_role('dialog', name='Search workspace')).to_be_visible()
            admin.keyboard.press('Escape')
            expect(admin.get_by_role('dialog', name='Search workspace')).not_to_be_visible()
            admin.locator('#workspace-content').get_by_role('button', name='Create issue', exact=True).click()
            dialog = admin.get_by_role('dialog')
            dialog.get_by_label('Title', exact=False).fill('Unfinished draft')
            dialog.get_by_role('button', name='Cancel', exact=True).click()
            expect(dialog).not_to_be_visible()
            admin.locator('#workspace-content').get_by_role('button', name='Create issue', exact=True).click()
            expect(dialog.get_by_label('Title', exact=False)).to_have_value('Unfinished draft')
            dialog.get_by_label('Start from a template', exact=True).select_option('bug')
            assert 'Steps to reproduce' in dialog.get_by_label('Description', exact=True).input_value()
            dialog.get_by_text('Draft from rough notes with AI', exact=True).click()
            dialog.get_by_label('Rough notes', exact=True).fill('Fictional checkout errors after a release. The cause is not confirmed.')
            dialog.get_by_role('button', name='Draft issue', exact=True).click()
            dialog.get_by_role('button', name='Cancel', exact=True).click()
            expect(dialog).not_to_be_visible()
            admin.locator('#workspace-content').get_by_role('button', name='Create issue', exact=True).click()
            dialog.get_by_text('Draft from rough notes with AI', exact=True).click()
            expect(dialog.get_by_role('button', name='Use draft in form', exact=True)).to_be_visible(timeout=30000)
            dialog.get_by_role('button', name='Use draft in form', exact=True).click()
            title = f'Checkout browser workflow {stamp}'
            dialog.get_by_label('Title', exact=False).fill(title)
            dialog.get_by_role('button', name='Create issue', exact=True).click()
            expect(dialog).not_to_be_visible()
            admin.get_by_role('link', name=re.compile('^' + re.escape(title))).first.click()
            admin.wait_for_url('**/incidents/*'); admin.wait_for_load_state('networkidle')
            issue_id = admin.url.split('/')[-1]
            list_reads = []
            admin.on('request', lambda r: list_reads.append(r.url) if r.method == 'GET' and urlparse(r.url).path == '/api/v1/incidents' else None)
            admin.reload(); admin.wait_for_load_state('networkidle')
            assert not list_reads, 'Collapsed related-issue search should not fetch an issue list'
            work = admin.get_by_role('region', name='Issue work', exact=True)
            work.get_by_label('Due date', exact=True).fill((date.today() + timedelta(days=1)).isoformat())
            work.get_by_label('Affected service', exact=True).fill('Payments')
            work.get_by_label('Labels, separated by commas', exact=True).fill('billing, browser-test')
            work.get_by_label('What is blocking progress?', exact=True).fill('Waiting for test logs')
            work.get_by_role('button', name='Save plan', exact=True).click()
            expect(work.get_by_text('Waiting for test logs', exact=False).first).to_be_visible()
            work.get_by_label('New task', exact=True).fill('Check the fictional error logs')
            work.get_by_label('New task owner', exact=True).select_option(accounts[1]['user']['id'])
            work.get_by_role('button', name='Add task', exact=True).click()
            expect(work.get_by_label('Check the fictional error logs', exact=True)).to_be_visible()
            work.get_by_label('Check the fictional error logs', exact=True).click()
            expect(work.get_by_label('Check the fictional error logs', exact=True)).to_be_checked()
            work.get_by_text('Attachments (', exact=False).click()
            work.get_by_label('Upload attachment', exact=True).set_input_files({'name': 'browser-evidence.txt', 'mimeType': 'text/plain', 'buffer': b'Fictional browser evidence'})
            expect(work.get_by_role('button', name=re.compile('browser-evidence.txt'))).to_be_visible()
            with admin.expect_request(lambda r: r.method == 'GET' and urlparse(r.url).path == '/api/v1/incidents'):
                work.get_by_text('Related issues (', exact=False).click()
            expect(work.get_by_label('Related issue', exact=True)).to_be_visible()
            admin.wait_for_load_state('networkidle')
            assert list_reads, 'Opening related-issue search must load its choices'
            work.get_by_text('Related issues (', exact=False).click()
            admin.get_by_role('button', name='Edit', exact=True).click()
            expect(admin.get_by_role('dialog')).to_be_visible()
            admin.get_by_role('dialog').get_by_role('button', name='Cancel', exact=True).click()
            admin.get_by_role('button', name='Explain this issue', exact=True).click()
            expect(admin.get_by_role('heading', name='What happened', exact=True)).to_be_visible(timeout=30000)
            work.get_by_text('Resolution report', exact=False).first.click()
            work.get_by_role('button', name='Draft report from explanation', exact=True).click()
            expect(work.get_by_role('textbox', name='What happened?', exact=True)).not_to_have_value('')
            work.get_by_role('textbox', name='What fixed it?', exact=True).fill('Fictional release rolled back')
            work.get_by_role('textbox', name='How was the fix verified?', exact=True).fill('Fictional checkout test completed')
            work.get_by_role('button', name='Save resolution report', exact=True).click()
            expect(work.get_by_text('Resolution report · Saved', exact=True)).to_be_visible()
            admin.screenshot(path=str(artifacts / 'admin-issue.png'), full_page=True)
            responder.goto(base + f'/incidents/{issue_id}'); responder.wait_for_load_state('networkidle')
            expect(responder.get_by_role('button', name='Add task', exact=True)).to_be_visible()
            responder.goto(base + '/settings/tools'); responder.wait_for_load_state('networkidle')
            expect(responder.get_by_role('button', name='Create rule', exact=True)).to_have_count(0)
            viewer.goto(base + f'/incidents/{issue_id}'); viewer.wait_for_load_state('networkidle')
            expect(viewer.get_by_role('button', name='Add task', exact=True)).to_have_count(0)
            expect(viewer.get_by_role('button', name='Save plan', exact=True)).to_have_count(0)
            api(2, f'/incidents/{issue_id}/work/tasks', 'POST', {'title': 'Denied task'}, 403)
            viewer.screenshot(path=str(artifacts / 'viewer-issue.png'), full_page=True)
            admin.goto(base + '/work'); admin.wait_for_load_state('networkidle')
            admin.get_by_role('button', name='All active', exact=True).click()
            admin.get_by_label('Saved view name', exact=True).fill('Browser team queue')
            admin.get_by_label('Share with team', exact=True).check()
            admin.get_by_role('button', name='Save this view', exact=True).click()
            expect(admin.get_by_role('button', name='Browser team queue (team)', exact=True)).to_be_visible()
            for width in [1440, 1024, 768, 390, 320]:
                admin.set_viewport_size({'width': width, 'height': 950})
                assert admin.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'), f'Work queue overflow at {width}'
                admin.screenshot(path=str(artifacts / f'work-{width}.png'), full_page=True)
            admin.set_viewport_size({'width': 1440, 'height': 1000})
            admin.goto(base + '/settings/tools'); admin.wait_for_load_state('networkidle')
            admin.get_by_label('Template name', exact=True).fill('Browser template')
            admin.get_by_label('Questions to ask', exact=True).fill('What changed?\nWhat is affected?')
            admin.get_by_role('button', name='Create template', exact=True).click()
            expect(admin.get_by_role('heading', name='Browser template', exact=True)).to_be_visible()
            admin.get_by_label('Rule name', exact=True).fill('Browser payments rule')
            admin.get_by_label('Match service', exact=True).fill('Payments')
            admin.get_by_role('combobox', name='Assign to', exact=True).select_option(accounts[1]['user']['id'])
            admin.get_by_role('button', name='Create rule', exact=True).click()
            expect(admin.get_by_text('Browser payments rule', exact=True)).to_be_visible()
            imported = api(0, '/productivity/import', 'POST', {'issues': [{'title': f'Imported {stamp}', 'service': 'Payments'}]}, 201)
            assert api(0, '/incidents/' + imported['imported'][0])['assignedToId'] == accounts[1]['user']['id']
            with admin.expect_download() as download:
                admin.get_by_role('button', name='Download issues as JSON', exact=True).click()
            download.value.save_as(str(artifacts / 'issues-export.json'))
            admin.goto(base + '/insights'); admin.wait_for_load_state('networkidle')
            expect(admin.get_by_role('heading', name='Active workload', exact=True)).to_be_visible()
            admin.goto(base + '/settings/account'); admin.wait_for_load_state('networkidle')
            expect(admin.get_by_role('heading', name='Active sessions', exact=True)).to_be_visible()
            expect(admin.get_by_role('button', name='Send verification email', exact=True)).to_be_disabled()
            admin.screenshot(path=str(artifacts / 'account.png'), full_page=True)
            admin.goto(base + '/dashboard'); admin.wait_for_load_state('networkidle')
            expect(admin.get_by_role('img', name='Bar chart of issues created over the last 14 days')).to_be_visible()
            chart = admin.get_by_role('img', name='Bar chart of issues created over the last 14 days')
            assert chart.locator('[tabindex="0"]').count() == 14
            assert chart.locator('[tabindex="0"] > div').evaluate_all('(bars) => Math.max(...bars.map(b => b.getBoundingClientRect().height))') > 100
            assert admin.locator('table caption').filter(has_text='Issues created per day').count() == 1
            assert admin.evaluate('document.documentElement.scrollWidth <= innerWidth + 1')
            logout = contexts[2].request.post(base + '/api/v1/auth/logout', headers={'Origin': base})
            assert logout.status == 200 and logout.json() == {'success': True}
            expired = contexts[2].request.get(base + '/api/v1/auth/session')
            assert expired.status == 401 and 'max-age=0' in expired.headers.get('set-cookie', '').lower()
            assert not errors, errors
            report = {'result': 'passed', 'roles': [a['user']['role'] for a in accounts], 'mock_ai': True, 'widths': [1440, 1024, 768, 390, 320], 'page_errors': errors}
            (artifacts / 'report.json').write_text(json.dumps(report, indent=2))
            print(json.dumps(report))
        except Exception:
            for index, page in enumerate(pages):
                try:
                    page.screenshot(path=str(artifacts / f'failure-{index}.png'), full_page=True)
                    (artifacts / f'failure-{index}.txt').write_text(page.locator('body').aria_snapshot())
                except Exception: pass
            raise
        finally:
            for context in contexts: context.close()
            browser.close()


if __name__ == '__main__':
    main()

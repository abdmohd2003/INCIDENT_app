"""Exercise the production public demo with real browser sessions.

Run with a dedicated fictional demo stack, never a workspace containing real data.
"""
import argparse
import json
import re
import time
from pathlib import Path
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect

parser = argparse.ArgumentParser()
parser.add_argument('--base-url', default='http://localhost:3001')
parser.add_argument('--artifacts', default='/tmp/incident-browser-artifacts')
args = parser.parse_args()
base = args.base_url.rstrip('/')
artifacts = Path(args.artifacts)
artifacts.mkdir(parents=True, exist_ok=True)

for attempt in range(60):
    try:
        with urlopen(base, timeout=2) as response:
            if response.status == 200:
                break
    except Exception:
        time.sleep(1)
else:
    raise RuntimeError('Frontend did not become ready')

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    context = browser.new_context(viewport={'width': 1440, 'height': 1000}, reduced_motion='reduce')
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    landing_response = page.goto(base)
    assert landing_response.headers.get('x-frame-options') == 'DENY'
    assert landing_response.headers.get('x-content-type-options') == 'nosniff'
    page.wait_for_load_state('networkidle')
    expect(page.get_by_role('heading', level=1)).to_have_text('When production breaks, keep the response moving.')
    expect(page.get_by_role('button', name='Explore demo', exact=True)).to_be_enabled()
    assert page.get_by_role('main').count() == 1
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    page.screenshot(path=str(artifacts / 'landing.png'), full_page=True)

    page.get_by_role('button', name='Explore demo', exact=True).click()
    page.wait_for_url('**/dashboard')
    page.wait_for_load_state('networkidle')
    expect(page.get_by_role('heading', name='Dashboard', exact=True)).to_be_visible()
    expect(page.get_by_text('Live updates', exact=True)).to_be_visible(timeout=10000)
    assert page.get_by_role('main').count() == 1
    cookie = next(item for item in context.cookies() if 'incident-session' in item['name'])
    assert cookie['httpOnly'] and cookie['sameSite'] == 'Strict'
    if cookie['name'].startswith('__Host-'):
        assert cookie['secure'] and cookie['path'] == '/'
    assert 'incident-session' not in page.evaluate('document.cookie')
    assert page.evaluate('localStorage.getItem("incident-auth-session")') is None
    session = page.request.get(base + '/api/v1/auth/session').json()
    assert session['isDemo'] and session['user']['role'] == 'VIEWER' and 'token' not in session
    assert page.request.post(base + '/api/v1/incidents', headers={'Origin': base}, data={'title': 'Must not be created'}).status == 403
    assert page.request.post(base + '/api/v1/auth/demo', headers={'Origin': 'https://untrusted.example'}).status == 403
    assert page.request.post(base + '/api/v1/auth/demo').status == 403
    page.screenshot(path=str(artifacts / 'dashboard.png'), full_page=True)

    page.get_by_role('link', name='Follow the response', exact=True).click()
    expect(page.get_by_role('heading', level=1)).to_have_text('Checkout errors after payment service release')
    expect(page.get_by_role('heading', name='Comments', exact=True)).to_be_visible()
    expect(page.get_by_text('Rollback complete; monitoring recovery', exact=True)).to_be_visible()
    assert page.get_by_role('button', name='Reopen incident', exact=True).count() == 0
    assert page.get_by_role('button', name='Add comment', exact=True).count() == 0
    page.screenshot(path=str(artifacts / 'incident.png'), full_page=True)

    page.get_by_role('link', name='Notifications', exact=True).click()
    expect(page.get_by_role('heading', name='Notifications', exact=True)).to_be_visible()
    expect(page.get_by_role('button', name='Mark as read', exact=True)).to_have_count(2)
    page.get_by_role('button', name='Mark as read', exact=True).first.click()
    expect(page.get_by_role('button', name='Mark as read', exact=True)).to_have_count(1)
    page.reload()
    expect(page.get_by_role('button', name='Mark as read', exact=True)).to_have_count(1)
    page.get_by_role('link', name='Team', exact=True).click()
    expect(page.get_by_role('heading', name='Team', exact=True)).to_be_visible()
    expect(page.get_by_text('Alex Morgan', exact=True)).to_be_visible()
    assert page.get_by_text('Team management will be built in Phase 11.').count() == 0

    page.get_by_role('button', name=re.compile('Search workspace')).click()
    page.get_by_role('combobox').fill('checkout')
    page.get_by_role('option', name=re.compile('Checkout errors')).click()
    expect(page.get_by_role('heading', level=1)).to_have_text('Checkout errors after payment service release')
    page.get_by_role('button', name='Account menu', exact=True).click()
    page.get_by_role('menuitem', name='Leave demo', exact=True).click()
    page.wait_for_url(base + '/')
    assert page.request.get(base + '/api/v1/auth/session').status == 401

    # A second visitor sees their own unread state, and deep links survive entry.
    second = browser.new_context(viewport={'width': 1280, 'height': 900})
    second_page = second.new_page()
    second_page.on('pageerror', lambda error: errors.append(str(error)))
    second_page.goto(base + '/notifications')
    expect(second_page.get_by_role('heading', name='Explore the workspace.', exact=True)).to_be_visible()
    second_page.get_by_role('button', name='Explore demo', exact=True).click()
    second_page.wait_for_url('**/notifications')
    expect(second_page.get_by_role('button', name='Mark as read', exact=True)).to_have_count(2)

    mobile = browser.new_context(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True, reduced_motion='reduce')
    mobile_page = mobile.new_page()
    mobile_page.on('pageerror', lambda error: errors.append(str(error)))
    mobile_page.goto(base)
    mobile_page.wait_for_load_state('networkidle')
    assert mobile_page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    mobile_page.screenshot(path=str(artifacts / 'mobile-landing.png'), full_page=True)
    mobile_page.get_by_role('button', name='Explore demo', exact=True).click()
    expect(mobile_page.get_by_role('heading', name='Dashboard', exact=True)).to_be_visible()
    mobile_page.get_by_role('button', name='Open navigation', exact=True).click()
    mobile_page.get_by_role('link', name='Team', exact=True).click()
    expect(mobile_page.get_by_role('heading', name='Team', exact=True)).to_be_visible()
    assert mobile_page.evaluate('document.documentElement.scrollWidth <= window.innerWidth')
    mobile_page.screenshot(path=str(artifacts / 'mobile-team.png'), full_page=True)

    page.goto(base + '/about')
    expect(page.get_by_role('heading', level=1)).to_have_text('An incident response workspace, end to end.')
    page.goto(base + '/page-that-does-not-exist')
    expect(page.get_by_role('heading', level=1)).to_have_text('This page isn’t here.')
    assert not errors, json.dumps(errors)
    print(json.dumps({'result': 'passed', 'checks': ['demo entry', 'HttpOnly session', 'no browser bearer token', 'CSRF rejection', 'read-only enforcement', 'realtime connection', 'guided response', 'private notification receipts', 'reload persistence', 'team', 'incident search', 'logout', 'deep links', 'mobile navigation', 'no horizontal overflow', 'case study', '404 recovery', 'no page exceptions'], 'artifacts': str(artifacts)}, indent=2))
    browser.close()

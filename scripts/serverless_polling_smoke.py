import json,uuid
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
import argparse
parser=argparse.ArgumentParser(description='Check visible/hidden polling on an isolated mock-AI stack.')
parser.add_argument('--base-url',default='http://localhost:13001')
parser.add_argument('--allow-write',action='store_true')
parser.add_argument('--report',default='/tmp/tracelorn-polling-report.json')
args=parser.parse_args()
from urllib.parse import urlparse
base=args.base_url.rstrip('/')
if not args.allow_write or urlparse(base).hostname not in ('localhost','127.0.0.1'):
 raise ValueError('Use a disposable localhost stack and --allow-write.')
with sync_playwright() as p:
 b=p.chromium.launch(headless=True); c=b.new_context(viewport={'width':1440,'height':1000}); page=c.new_page();errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 stamp=uuid.uuid4().hex
 r=c.request.post(base+'/api/v1/auth/register',headers={'Origin':base},data={'name':'Polling test','email':f'poll-{stamp}@example.invalid','password':'test-polling-password-12345'});assert r.status==201
 page.clock.install();page.goto(base+'/incidents');page.wait_for_load_state('networkidle');expect(page.get_by_role('button',name='Auto refresh · 1 min')).to_be_visible()
 requests=[];page.on('request',lambda r:requests.append(r.url) if '/api/v1/' in r.url else None)
 page.clock.fast_forward(60010);page.wait_for_timeout(500)
 assert len([u for u in requests if '/productivity/revision' in u])==1,requests
 assert not [u for u in requests if '/productivity/revision' not in u],requests
 requests.clear()
 r=c.request.post(base+'/api/v1/incidents',headers={'Origin':base},data={'title':'Arrived by polling '+stamp,'severity':'SEV3'});assert r.status==201
 page.clock.fast_forward(60010);expect(page.get_by_text('Arrived by polling '+stamp,exact=True)).to_be_visible(timeout=15000)
 assert not [u for u in requests if '/realtime-ticket' in u]
 # Background tabs do not poll. Emulate visibility and advance the same clock.
 page.evaluate("Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'))")
 page.wait_for_timeout(500);requests.clear();page.clock.fast_forward(180010);page.wait_for_timeout(300)
 assert not [u for u in requests if '/productivity/revision' in u],requests
 assert not errors,errors
 report={'result':'passed','unchanged_minute_api_requests':1,'unchanged_minute_full_list_fetches':0,'changed_revision_refreshes_issue_list':True,'hidden_tab_poll_requests_over_three_minutes':0,'socket_ticket_requests':0,'page_errors':errors}
 Path(args.report).write_text(json.dumps(report,indent=2));print(json.dumps(report));b.close()

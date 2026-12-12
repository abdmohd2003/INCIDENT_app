"""Reproducible local-only HTTPS performance checks with synthetic workspaces.

Run setup once; reuse its private state for both measurements. Browser timing and
API load are separate runs. This deliberately never sends live AI requests.
"""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import http.client
import threading
import json
import math
import os
from pathlib import Path
import ssl
import time
import urllib.error
import urllib.request
from urllib.parse import urlparse
import uuid

TLS = ssl._create_unverified_context()


def summarize(values):
    values = sorted(values)
    def percentile(p):
        return round(values[max(0, math.ceil(len(values) * p) - 1)], 2) if values else None
    return {'count': len(values), 'median': percentile(.5), 'p95': percentile(.95), 'max': percentile(1)}


def request(base, path, cookie=None, method='GET', data=None):
    headers = {'Content-Type': 'application/json', 'Origin': base}
    if cookie:
        headers['Cookie'] = cookie
    req = urllib.request.Request(base + '/api/v1' + path, method=method, headers=headers,
                                data=json.dumps(data).encode() if data is not None else None)
    try:
        with urllib.request.urlopen(req, context=TLS, timeout=30) as response:
            raw = response.read()
            return response.status, json.loads(raw), response.headers.get('Set-Cookie'), len(raw)
    except urllib.error.HTTPError as error:
        return error.code, {}, None, 0


def setup(args):
    assert not Path(args.state).exists(), 'Use an existing state file for comparisons, or choose a new state path.'
    status, config, _, _ = request(args.base_url, '/auth/config')
    assert status == 200 and config.get('aiProvider') == 'mock' and config.get('registrationEnabled') and not config.get('demoEnabled')
    accounts = []
    stamp = uuid.uuid4().hex[:12]
    for index in range(2):
        email, password = f'bench-{stamp}-{index}@example.invalid', 'synthetic-benchmark-password-12345'
        status, session, cookie, _ = request(args.base_url, '/auth/register', method='POST', data={'name': f'Benchmark {index}', 'workspaceName': f'Benchmark {index}', 'email': email, 'password': password})
        assert status == 201, ('register', status)
        cookie = cookie.split(';', 1)[0]
        prefix = f'Benchmark {index} issue'
        for offset in range(0, args.issues, 50):
            rows = [{'title': f'{prefix} {n:04d}', 'description': ('Fictional performance fixture. Cause not confirmed. ' * 20), 'severity': ['SEV1', 'SEV2', 'SEV3', 'SEV4'][n % 4], 'service': f'Service {n % 5}', 'labels': ['benchmark', f'group-{n % 8}']} for n in range(offset, min(offset + 50, args.issues))]
            status, result, _, _ = request(args.base_url, '/productivity/import', cookie, 'POST', {'issues': rows})
            assert status == 201 and len(result['imported']) == len(rows), ('import', status)
        status, result, _, _ = request(args.base_url, '/incidents?limit=100', cookie)
        assert status == 200 and result['pagination']['total'] == args.issues
        issue = result['data'][0]
        assert request(args.base_url, f"/incidents/{issue['id']}/assign", cookie, 'PATCH', {'userId': session['user']['id']})[0] == 200
        for n in range(3):
            assert request(args.base_url, f"/incidents/{issue['id']}/work/tasks", cookie, 'POST', {'title': f'Benchmark next step {n}', 'assignedToId': session['user']['id']})[0] == 201
        assert request(args.base_url, '/productivity/views', cookie, 'POST', {'name': 'Benchmark active', 'shared': True, 'filters': {'queue': 'active'}})[0] == 201
        assert request(args.base_url, f"/incidents/{issue['id']}/explanation", cookie, 'POST')[0] == 202
        for _ in range(100):
            _, state, _, _ = request(args.base_url, f"/incidents/{issue['id']}/explanation", cookie)
            if state.get('status') == 'ready':
                break
            time.sleep(.1)
        assert state.get('status') == 'ready'
        accounts.append({'email': email, 'password': password, 'cookie': cookie, 'workspace': session['workspace']['id'], 'user': session['user']['id'], 'issue': issue['id'], 'prefix': prefix})
    value = {'base_url': args.base_url, 'issues_per_workspace': args.issues, 'accounts': accounts}
    target = Path(args.state); target.parent.mkdir(parents=True, exist_ok=True)
    fd = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
    with os.fdopen(fd, 'w') as stream:
        json.dump(value, stream)
    print(json.dumps({'setup': 'passed', 'workspaces': 2, 'issues_per_workspace': args.issues}))


def state_for(args):
    value = json.loads(Path(args.state).read_text())
    assert value['base_url'] == args.base_url
    _, config, _, _ = request(args.base_url, '/auth/config')
    assert config.get('aiProvider') == 'mock', 'Benchmark must use mock AI.'
    for account in value['accounts']:
        status, session, _, _ = request(args.base_url, '/auth/session', account['cookie'])
        assert status == 200 and session['workspace']['id'] == account['workspace'], 'Session expired; create a new private benchmark state or refresh its test session.'
    return value


def load(args):
    state = state_for(args)
    results = []
    names = ['issues', 'dashboard', 'insights', 'members', 'views', 'work', 'cached_ai', 'comments']
    # Keep one TLS connection per load thread, as a real browser reuses connections.
    # Avoid measuring a Python TLS handshake bottleneck on every request.
    transport_context = threading.local()
    target = urlparse(args.base_url)
    connections = []
    def fetch(path, cookie, method):
        if not hasattr(transport_context, 'connection'):
            transport_context.connection = http.client.HTTPSConnection(target.hostname, target.port or 443, context=TLS, timeout=30)
            connections.append(transport_context.connection)
        transport_context.connection.request(method, '/api/v1' + path, headers={'Cookie': cookie, 'Origin': args.base_url, 'Content-Type': 'application/json'})
        response = transport_context.connection.getresponse()
        raw = response.read()
        return response.status, json.loads(raw), len(raw)
    def perform(index):
        account = state['accounts'][index % 2]
        operation = (index // 2) % len(names)
        paths = ['/incidents?limit=20', '/incidents/stats', '/productivity/insights', '/users', '/productivity/views', f"/incidents/{account['issue']}/work", f"/incidents/{account['issue']}/explanation", f"/incidents/{account['issue']}/comments"]
        started = time.perf_counter()
        try:
            status, data, size = fetch(paths[operation], account['cookie'], 'POST' if operation == 6 else 'GET')
            if status != 200:
                return {'operation': names[operation], 'ms': (time.perf_counter()-started)*1000, 'error': f'HTTP {status}', 'bytes': size}
            if operation == 0:
                assert data['pagination']['total'] == state['issues_per_workspace'] and all(i['workspaceId'] == account['workspace'] for i in data['data'])
            elif operation == 1:
                assert data['active'] == state['issues_per_workspace']
            elif operation == 2:
                assert sum(i['count'] for i in data['workload']) == state['issues_per_workspace']
            elif operation == 3:
                assert [i['id'] for i in data['users']] == [account['user']]
            elif operation == 4:
                assert len(data['views']) == 1
            elif operation == 5:
                assert len(data['tasks']) == 3
            elif operation == 6:
                assert data['cached']
            elif operation == 7:
                assert data['comments'] == []
            return {'operation': names[operation], 'ms': (time.perf_counter()-started)*1000, 'error': None, 'bytes': size}
        except Exception as error:
            return {'operation': names[operation], 'ms': (time.perf_counter()-started)*1000, 'error': type(error).__name__, 'bytes': 0}
    # Same warmup and exact request mix for both versions. Keep warmup out of results.
    for index in range(16):
        assert perform(index)['error'] is None
    for clients in args.clients:
        for repeat in range(args.repeats):
            started = time.perf_counter()
            with ThreadPoolExecutor(max_workers=clients) as executor:
                rows = list(executor.map(perform, range(args.requests)))
            elapsed = time.perf_counter()-started
            for connection in connections: connection.close()
            connections.clear()
            failures = [r['error'] for r in rows if r['error']]
            result = {'concurrency': clients, 'repeat': repeat+1, 'requests': args.requests, 'elapsed_seconds': round(elapsed,3), 'requests_per_second': round(args.requests/elapsed,2), 'latency_ms': summarize([r['ms'] for r in rows]), 'failures': len(failures), 'failure_types': sorted(set(failures)), 'endpoints': {name: summarize([r['ms'] for r in rows if r['operation']==name]) for name in names}}
            results.append(result)
            print(json.dumps({'label': args.label, **result}), flush=True)
            time.sleep(2)
    output = {'label': args.label, 'environment': 'local production Docker images, HTTPS ingress, same Dokploy CPU/memory ceilings', 'dataset': {'workspaces': 2, 'issues_per_workspace': state['issues_per_workspace']}, 'fixture_fingerprint': hashlib.sha256(json.dumps([{'workspace': a['workspace'], 'issue': a['issue']} for a in state['accounts']],sort_keys=True).encode()).hexdigest(), 'runs': results, 'live_ai': False}
    Path(args.report).write_text(json.dumps(output,indent=2)+'\n')
    if any(r['failures'] for r in results):
        raise SystemExit(1)


def browser(args):
    from playwright.sync_api import sync_playwright
    state = state_for(args)
    account = state['accounts'][0]
    routes = [('home', '/', 'h1'), ('work', '/work', '[aria-label="Work queue issues"] li'), ('issues', '/incidents', f'a[href="/incidents/{account["issue"]}"]'), ('dashboard', '/dashboard', '[aria-label="Issue statistics"]'), ('detail', f'/incidents/{account["issue"]}', '[aria-label="Issue work"] li')]
    observer = """window.__perf={lcp:0,cls:0,longTasks:0};new PerformanceObserver(l=>{for(const e of l.getEntries())window.__perf.lcp=e.startTime}).observe({type:'largest-contentful-paint',buffered:true});new PerformanceObserver(l=>{for(const e of l.getEntries())if(!e.hadRecentInput)window.__perf.cls+=e.value}).observe({type:'layout-shift',buffered:true});new PerformanceObserver(l=>{for(const e of l.getEntries())window.__perf.longTasks+=e.duration}).observe({type:'longtask',buffered:true});"""
    rows=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(headless=True)
        try:
            for viewport in [{'name':'desktop','width':1440,'height':1000},{'name':'mobile','width':390,'height':844}]:
                for name, path, selector in routes:
                    warm_context=None
                    for cache in ['cold','warm']:
                        for repeat in range(args.samples):
                            context = browser.new_context(viewport={'width':viewport['width'],'height':viewport['height']},ignore_https_errors=True,reduced_motion='reduce') if cache=='cold' or warm_context is None else warm_context
                            if cache=='warm':warm_context=context
                            # Reuse the exact same existing authenticated test session, without another login.
                            cookie_name,cookie_value=account['cookie'].split('=',1)
                            context.add_cookies([{'name':cookie_name,'value':cookie_value,'url':args.base_url,'httpOnly':True,'secure':True,'sameSite':'Strict'}])
                            page=context.new_page(); errors=[]; page.on('pageerror',lambda e:errors.append(str(e)))
                            page.add_init_script(observer)
                            if cache=='warm' and repeat==0:
                                page.goto(args.base_url+path,wait_until='domcontentloaded'); page.locator(selector).first.wait_for(state='visible'); page.wait_for_load_state('networkidle')
                            page.goto(args.base_url+path,wait_until='domcontentloaded')
                            page.locator(selector).first.wait_for(state='visible',timeout=30000)
                            page.evaluate('()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))')
                            ready=page.evaluate('performance.now()')
                            page.wait_for_load_state('networkidle')
                            metrics=page.evaluate("""()=>{const n=performance.getEntriesByType('navigation')[0];const p=performance.getEntriesByType('paint');const r=performance.getEntriesByType('resource');return {ttfb_ms:n.responseStart,dom_content_loaded_ms:n.domContentLoadedEventEnd,load_event_ms:n.loadEventEnd,fcp_ms:p.find(e=>e.name==='first-contentful-paint')?.startTime??null,lcp_ms:window.__perf.lcp,cls:window.__perf.cls,long_task_ms:window.__perf.longTasks,js_transfer_bytes:r.filter(e=>new URL(e.name).pathname.endsWith('.js')).reduce((s,e)=>s+e.transferSize,0),resource_transfer_bytes:r.reduce((s,e)=>s+e.transferSize,0)}}""")
                            metrics.update({'app_ready_ms':ready,'route':name,'viewport':viewport['name'],'cache':cache,'repeat':repeat+1,'page_errors':errors})
                            assert not errors, errors
                            rows.append(metrics)
                            page.close()
                            if cache=='cold':context.close()
                        print(json.dumps({'label': args.label, 'viewport': viewport['name'], 'route': name, 'cache': cache, 'samples': args.samples}), flush=True)
                        if warm_context:warm_context.close();warm_context=None
            output={'label':args.label,'environment':'local Chromium, no network or CPU throttling; hard navigations; browser cache cold/warm measured separately','samples_per_cell':args.samples,'rows':rows,'summary':[]}
            for viewport in ['desktop','mobile']:
                for name,_,_ in routes:
                    for cache in ['cold','warm']:
                        cell=[r for r in rows if r['viewport']==viewport and r['route']==name and r['cache']==cache]
                        output['summary'].append({'viewport':viewport,'route':name,'cache':cache,**{key:summarize([r[key] for r in cell if r[key] is not None]) for key in ['app_ready_ms','ttfb_ms','fcp_ms','lcp_ms','load_event_ms','long_task_ms','js_transfer_bytes','resource_transfer_bytes']}})
            Path(args.report).write_text(json.dumps(output,indent=2)+'\n')
            print(json.dumps({'label':args.label,'browser_samples':len(rows),'report':args.report,'desktop_cold':[{k:r[k] for k in ['route','app_ready_ms','ttfb_ms','fcp_ms','lcp_ms','js_transfer_bytes']} for r in output['summary'] if r['viewport']=='desktop' and r['cache']=='cold']}))
        finally:browser.close()


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument('mode',choices=['setup','load','browser'])
    parser.add_argument('--base-url',default='https://localhost:14443')
    parser.add_argument('--state',default='/tmp/tracelorn-benchmark-state.json')
    parser.add_argument('--report',default='/tmp/tracelorn-benchmark.json')
    parser.add_argument('--label',default='before')
    parser.add_argument('--allow-write',action='store_true')
    parser.add_argument('--issues',type=int,default=500)
    parser.add_argument('--requests',type=int,default=600)
    parser.add_argument('--clients',type=int,nargs='+',default=[20,50,100])
    parser.add_argument('--repeats',type=int,default=3)
    parser.add_argument('--samples',type=int,default=7)
    args=parser.parse_args();args.base_url=args.base_url.rstrip('/')
    assert urlparse(args.base_url).hostname in ['localhost','127.0.0.1'], 'Local hosts only.'
    assert args.mode!='setup' or args.allow_write, 'Setup writes synthetic data; pass --allow-write.'
    assert 1<=args.issues<=2000 and 1<=args.requests<=5000 and all(1<=c<=100 for c in args.clients) and 1<=args.repeats<=5 and 3<=args.samples<=15
    {'setup':setup,'load':load,'browser':browser}[args.mode](args)


if __name__=='__main__':main()

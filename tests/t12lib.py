# v12 の API テストの共通の道具（BASE と箱のフォルダは引数から。合言葉は箱の .dev.vars から読む。値は表示しない）
import json, os, re, sys, glob, sqlite3, subprocess, urllib.request, urllib.error, urllib.parse
BASE = sys.argv[1]; DIR = sys.argv[2]; DBMODE = sys.argv[3] if len(sys.argv) > 3 else 'plain'
KEYS = dict(l.rstrip('\n').split('=', 1) for l in open(os.path.join(DIR, '.dev.vars')) if '=' in l)
WORKER = os.path.join(DIR, 'worker.js')
NAME = {'BOARD_KEY': 'boardowner', 'KEY_TSUNAGI': 'tsunagi', 'KEY_TETSUDAI': 'tetsudai', 'KEY_MIMAWARI': 'mimawari'}
KEY_OF = {v: k for k, v in NAME.items()}
ok = bad = 0
def check(n, c, e=''):
    global ok, bad
    if c: ok += 1; print('  ok  ', n)
    else: bad += 1; print('  FAIL', n, json.dumps(e, ensure_ascii=False, default=str)[:600] if e != '' else '')
def finish():
    print(f'{ok} ok / {bad} fail'); sys.exit(int(bool(bad)))
class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
_op = urllib.request.build_opener(_NoRedirect)
def req(method, path, who=None, body=None, headers=None, cookie=None, ui=False, raw=False):
    h = dict(headers or {})
    if who: h['x-board-key'] = KEYS[KEY_OF.get(who, who)]
    if cookie: h['cookie'] = cookie
    if ui: h['x-board-ui'] = '1'
    data = None
    if body is not None:
        if isinstance(body, (bytes, bytearray)): data = bytes(body)
        else: data = json.dumps(body).encode(); h.setdefault('content-type', 'application/json')
    r = urllib.request.Request(BASE + path, method=method, data=data, headers=h)
    try:
        res = _op.open(r, timeout=40); s, hd, b = res.status, {k.lower(): v for k, v in res.headers.items()}, res.read()
    except urllib.error.HTTPError as e: s, hd, b = e.code, {k.lower(): v for k, v in e.headers.items()}, e.read()
    if raw: return s, hd, b
    try: return s, json.loads(b)
    except Exception: return s, b.decode('utf-8', 'replace')
def login(who):
    data = urllib.parse.urlencode({'username': 'test', 'password': KEYS[KEY_OF[who]]}).encode()
    r = urllib.request.Request(BASE + '/login', method='POST', data=data, headers={'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin'})
    try: res = _op.open(r); hd = res.headers
    except urllib.error.HTTPError as e: hd = e.headers
    c = [v for k, v in hd.items() if k.lower() == 'set-cookie']
    m = re.search(r'(__Host-idobata=[^;]+)', ' '.join(c))
    return m.group(1) if m else None
def d1():
    if os.environ.get("FIXTURE_DB"): return os.environ["FIXTURE_DB"]
    d = os.path.join(DIR, '.wrangler/state/v3/d1/miniflare-D1DatabaseObject/')
    return os.path.join(d, [f for f in os.listdir(d) if f.endswith('.sqlite') and 'metadata' not in f][0])
def q(sql, *a):
    c = sqlite3.connect(d1()); c.row_factory = sqlite3.Row
    try: return [dict(r) for r in c.execute(sql, a)]
    finally: c.close()
def x(sql, *a):
    c = sqlite3.connect(d1())
    try: c.execute(sql, a); c.commit()
    finally: c.close()
def kv_keys():
    out = set()
    for f in glob.glob(os.path.join(DIR, '.wrangler/state/v3/kv/miniflare-KVNamespaceObject/*.sqlite')):
        c = sqlite3.connect(f)
        try: out |= {r[0] for r in c.execute('SELECT key FROM _mf_entries')}
        except Exception: pass
        finally: c.close()
    return out
def module_src(begin, end):
    s = open(WORKER, encoding='utf-8').read()
    return s[s.index(begin):s.index(end)]
def node(js):
    r = subprocess.run(['node', '--input-type=module', '-e', js], capture_output=True, text=True)
    if r.returncode: print(r.stderr[-1500:])
    return json.loads(r.stdout.strip().splitlines()[-1]) if r.stdout.strip() else None

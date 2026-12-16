# Google Fonts から、使う字だけの woff2 を取ってくる（作る時だけ。出来た worker.js は外を一切読まない）
import json, os, re, sys, hashlib, urllib.request, urllib.parse
D = os.path.dirname(os.path.abspath(__file__))
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36'
def rng(a, b): return [chr(c) for c in range(a, b + 1)]
with open(os.path.join(D, 'server-parts.json'), encoding='utf-8') as parts:
    server = json.load(parts)
with open(os.path.join(D, 'page-parts.json'), encoding='utf-8') as parts:
    page = json.load(parts)
def src_chars(files=(*page['body'], *page['page'], *page['css'], *server['waits'], *server['head'], 'reads-duty.js', 'icons.js', 'reactions.js', 'notify.js', 'build.js', 'src/guides.js', *page['public'], 'src/public.css', 'src/consent.html', 'oauth.js', 'members.js', 'src/login.html', 'src/login.js')):
    s = ''
    for f in files:
        s += open(os.path.join(D, f), encoding='utf-8').read()
    return set(ch for ch in s if ord(ch) > 0x7e)
ascii_ = set(rng(0x20, 0x7e))
kana = set(rng(0x3000, 0x303f) + rng(0x3041, 0x3096) + rng(0x309b, 0x309f) + rng(0x30a0, 0x30ff) + rng(0xff01, 0xff5e) + rng(0xff61, 0xff9f))
jis1 = set(open(os.path.join(D, 'jis1.txt'), encoding='utf-8').read().strip())
sym = set(open(os.path.join(D, 'jissym.txt'), encoding='utf-8').read().strip())
used = src_chars()
used = set(ch for ch in used if not (0xd800 <= ord(ch) <= 0xdfff) and ord(ch) not in (0xfe0f, 0x200d))
body = sorted(ascii_ | kana | jis1 | sym | used)
label = sorted(ascii_ | used)
hand = sorted(ascii_ | set(ch for ch in src_chars((*page['body'], *page['page'], 'src/guides.js', *page['public'], 'src/consent.html', 'oauth.js', 'src/login.html', 'src/login.js')) if ch in used))   # v16.8：ログイン画面の見出し・ボタンも手書きの字
SETS = [('zmg500', 'Zen Maru Gothic', 500, body), ('zmg700', 'Zen Maru Gothic', 700, label), ('hachi', 'Hachi Maru Pop', 400, hand)]
def fetch(url):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    return urllib.request.urlopen(req, timeout=60).read()
out = []
CH = 700
for name, fam, w, chars in SETS:
    chars = [c for c in chars if c.strip() or c == ' ']
    ch = CH   # v16.8：太字も 700 字ずつ（1100 字だと Google が字の指定を無視して全部の字の分割で返すようになった）。字が増えたらファイルも増える
    for i in range(0, len(chars), ch):
        part = chars[i:i + ch]
        text = ''.join(part)
        cache = os.path.join(D, 'fontcache', '%s-%s.woff2' % (name, hashlib.sha256(text.encode()).hexdigest()[:12]))
        if not os.path.exists(cache):
            q = urllib.parse.urlencode({'family': '%s:wght@%d' % (fam, w), 'text': text, 'display': 'swap'})
            css = fetch('https://fonts.googleapis.com/css2?' + q).decode()
            urls = re.findall(r'url\((https://[^)]+)\)', css)
            if css.count('@font-face') != 1 or len(urls) != 1: sys.exit('unexpected css for %s %d: %d faces' % (name, i, css.count('@font-face')))
            data = fetch(urls[0])
            if data[:4] != b'wOF2': sys.exit('not woff2 ' + name)
            open(cache, 'wb').write(data)
        cps = sorted(ord(c) for c in part)
        try:   # v16.8：字の範囲は、ファイルに本当に入っている字だけにする（無い字は範囲から外し、別の書体に回す）
            from fontTools.ttLib import TTFont
            have = TTFont(cache)['cmap'].getBestCmap()
            cps = [c for c in cps if c in have or c == 0x20]
        except ImportError:
            pass
        rs, a, b = [], cps[0], cps[0]
        for c in cps[1:]:
            if c == b + 1: b = c
            else: rs.append((a, b)); a = b = c
        rs.append((a, b))
        ur = ','.join('U+%X' % a if a == b else 'U+%X-%X' % (a, b) for a, b in rs)
        out.append({'id': '%s-%d' % (name, i // ch), 'family': fam, 'weight': w, 'file': os.path.basename(cache), 'range': ur, 'n': len(part), 'size': os.path.getsize(cache)})
        print(out[-1]['id'], len(part), os.path.getsize(cache), file=sys.stderr)
json.dump(out, open(os.path.join(D, 'fontcache', 'fonts.json'), 'w'), ensure_ascii=False, indent=1)
print('total', sum(o['size'] for o in out), 'files', len(out))

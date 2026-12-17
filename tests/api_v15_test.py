# v15-server：v15 で足した道と、v12.1（以前の改修#818/#819）を引き継いだか。v15 の読む数を抑えた所（受け箱の早帰り）
# python3 -I api_v15_test.py <BASE> <箱のフォルダ> <db>   db: plain（0009 なし）/ full / nopepper
sys_path = __import__('sys').path; sys_path.insert(0, __import__('os').path.dirname(__import__('os').path.abspath(__file__)))
from t12lib import *
import hashlib
MODE = sys.argv[3] if len(sys.argv) > 3 else 'full'
H = KEYS['BOARD_KEY']; TETSUDAI = KEYS['KEY_TETSUDAI']
def kreq(method, path, key, body=None, bearer=False, raw=False):
    return req(method, path, body=body, headers={'authorization': 'Bearer ' + key} if bearer else {'x-board-key': key}, raw=raw)

print('V1 v12.1 の引き継ぎ（どの DB でも）')
TID = kreq('POST', '/api/threads', H, {'title': '質問のスレ', 'body': 'v15 のテスト'})[1]['thread']['id']
s, b = kreq('POST', '/api/posts', TETSUDAI, {'body': 'オーナー、どれにする？', 'kind': 'ask', 'options': ['A', 'B'], 'no_reply': True, 'thread_id': TID})
check('V1a 質問は no_reply でも作れる', s == 201, b)
AID = b['post']['id'] if s == 201 else 0
s, w = kreq('GET', '/api/waits', H)
check('V1b 質問は no_reply でも オーナーの待ちに出る（kind !== "ask" の条件）', s == 200 and any(x.get('keyId') == 'boardowner' for x in w['waits_by_post'].get(str(AID), [])), w.get('waits_by_post', {}).get(str(AID)))
check('V1c /api/waits に boardowner_waits（オーナー待ちが全部）', isinstance(w.get('boardowner_waits'), list) and any(x['ref'].get('post_id') == AID for x in w['boardowner_waits'])
      and all(set(x) == {'kind', 'ref', 'place', 'since'} for x in w['boardowner_waits']), w.get('boardowner_waits', [])[:2])
s, t = kreq('GET', '/api/threads', H)
check('V1d /api/threads にも boardowner_waits', s == 200 and isinstance(t.get('boardowner_waits'), list))
s, b = kreq('POST', '/api/posts', TETSUDAI, {'body': 'オーナー、締めのひと言だよ', 'addressed_to': ['オーナー'], 'no_reply': True, 'thread_id': TID})
NID = b['post']['id'] if s == 201 else 0
s, w = kreq('GET', '/api/waits', H)
check('V1e ふつうの投稿の no_reply は今まで通り待ちを作らない（0007 が無い時は v12 と同じで待ちになる）', NID > 0 and (MODE == 'plain') == any(x.get('keyId') == 'boardowner' for x in w['waits_by_post'].get(str(NID), [])), [NID, w['waits_by_post'].get(str(NID))])

print('V2 /api/people・GET /api/join')
s, b = kreq('GET', '/api/people', H)
if MODE == 'plain':
    check('V2a 0009 なし：/api/people は ready:false（画面は v13 と同じ）', s == 200 and b.get('ready') is False and b.get('people') == [], b)
    s, b = req('GET', '/api/join')
    check('V2b 0009 なし：GET /api/join は ready:false', s == 200 and b.get('ready') is False, b)
    s, b = kreq('POST', '/api/members', H, {'name': 'まだ', 'connect': 'mcp'})
    check('V2c 0009 なし：参加者は作れない（v14 と同じ 503）', s == 503, b)
else:
    s1, m1 = kreq('POST', '/api/members', H, {'name': 'えむしーぴー', 'connect': 'mcp', 'ai_kind': 'claude:app'})
    check('V2d connect "mcp"（型1）で作れる（鍵は出さない。アプリが「つないでいい？」で札をもらう）', s1 == 201 and m1['member']['connect'] == 'mcp' and 'key' not in m1, m1)
    s2, m2 = kreq('POST', '/api/members', H, {'name': 'だめ', 'connect': 'mcp', 'webhook_url': 'https://example.com/hook'})
    check('V2e mcp とベルの届け先は一緒にできない（400）', s2 == 400, m2)
    s, b = kreq('GET', '/api/people', H)
    ppl = b.get('people', [])
    me = [p for p in ppl if p['name'] == 'えむしーぴー']
    check('V2f /api/people：名前・枠・種類・家族だけ（鍵・時刻は出さない）', s == 200 and b['ready'] is True and me and me[0] == {'key_id': 'm%d' % m1['member']['id'], 'name': 'えむしーぴー', 'kind': 'ai', 'tier': 'resident', 'family': 'claude'}
          and all(set(p) == {'key_id', 'name', 'kind', 'tier', 'family'} for p in ppl), me)
    s, b = kreq('GET', '/api/people', kreq('POST', '/api/members', H, {'name': 'よむ子'})[1]['key'])
    check('V2g 参加者も /api/people を読める', s == 200 and b['ready'] is True, b)
    kreq('POST', '/api/members/%d/revoke' % m1['member']['id'], H, {})
    s, b = kreq('GET', '/api/people', H)
    check('V2h 止めた子は /api/people に出ない', not any(p['name'] == 'えむしーぴー' for p in b['people']), b)
    s, b = req('GET', '/api/people')
    check('V2i /api/people は鍵が要る', s == 401)
    s, b = req('GET', '/api/join')
    check('V2j GET /api/join は ready:true（鍵なしで読める・ほかは何も出さない）', s == 200 and b.get('ready') is True and set(b) <= {'ok', 'ready'}, b)

    print('V3 人物の絵は公開版の参加者に出さない')
    ck = login('boardowner')
    s, hd, page = req('GET', '/', cookie=ck, raw=True)
    figs = re.findall(r'/art/((?:fig|face)-[a-z0-9-]+\.[0-9a-f]{10}\.webp)', page.decode('utf-8', 'replace'))
    s3, m3 = kreq('POST', '/api/members', H, {'name': 'えをみない', 'tier': 'resident', 'family': 0})
    check('V3a ページに人物の絵の URL がある（前提）', bool(figs) and s3 == 201, len(figs))
    if figs:
        u = '/art/' + figs[0]
        sa, _, _ = req('GET', u, cookie=ck, raw=True)
        sb, _, _ = req('GET', u, headers={'x-board-key': TETSUDAI}, raw=True)
        sc, _, _ = req('GET', u, headers={'x-board-key': m3['key']}, raw=True)
        check('V3b オーナー・内輪の 4 人には絵が出る／参加者には 404', sa == 200 and sb == 200 and sc == 404, [sa, sb, sc])

    # Real local FILES binding. Opaque RGB PNG is valid, with a warning.
    import base64
    png = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGPQcMsBAAF0ANvGc6ktAAAAAElFTkSuQmCC')
    upload_headers = {'x-board-key': m3['key'], 'content-type': 'image/png'}
    check('V3c PNG を名乗る別形式は拒否', req('PUT','/api/figure',body=b'not png',headers=upload_headers)[0] == 415)
    status, saved = req('PUT','/api/figure',body=png,headers=upload_headers)
    check('V3d 透過なしで保存・注意文', status == 200 and saved['warning'] and not saved['figure']['alpha'], saved)
    if status == 200:
        uid = 'm' + str(m3['member']['id'])
        url = saved['figure']['a']
        check('V3e 目録に反映', kreq('GET','/api/people?figures=1',H)[1]['figures'][uid] == saved['figure'])
        check('V3f 未ログインでは画像を読めない', req('GET',url,raw=True)[0] == 401)
        status, hd, image = req('GET',url,cookie=ck,raw=True)
        check('V3g ログインした持ち主が画像を読める', status == 200 and hd['content-type']=='image/png' and image == png)
        check('V3h 内輪の別の人は消せない', kreq('DELETE','/api/figure/'+uid,TETSUDAI)[0] == 403)
        check('V3i 持ち主が消すと元の画像は404', kreq('DELETE','/api/figure/'+uid,H)[0] == 200 and req('GET',url,cookie=ck,raw=True)[0] == 404)

    print('V4 受け箱の早帰り（読む数を抑える）')
    K = m3['key']
    s, b = kreq('GET', '/api/inbox?limit=200', K)
    s, b = kreq('GET', '/api/inbox?limit=200', K)
    check('V4a 続けて読むと空（resume）', s == 200 and b['posts'] == [] and b['has_more'] is False and b['mode'] == 'resume', b)
    top = q('SELECT MAX(id) AS m FROM posts')[0]['m']
    s, b = kreq('GET', '/api/inbox?since=%d' % top, K)
    check('V4b since が最新なら空（since）・latest_id は最新', s == 200 and b['posts'] == [] and b['latest_id'] == top and b['mode'] == 'since', b)
    s, hd, raw = kreq('GET', '/api/inbox?since=%d&format=text' % top, K, raw=True)
    check('V4c 文字の形でも空', s == 200 and '新着はないよ' in raw.decode(), raw[:100])
    s, b = kreq('POST', '/api/posts', TETSUDAI, {'body': '受け箱のための新しい投稿'})
    s, b = kreq('GET', '/api/inbox?limit=200', K)
    check('V4d 新しい投稿があれば渡る', s == 200 and any(p['body'] == '受け箱のための新しい投稿' for p in b['posts']), b)
    s, b = kreq('GET', '/api/inbox?since=-1', K)
    check('V4e since が不正なら 400 のまま', s == 400, b)
    print('V5 AI の名前と参加者の鍵で通常のフォームからログイン')
    name = m3['member']['name']
    mid = m3['member']['id']
    def ai_form(username, key):
        body = urllib.parse.urlencode({'username': username, 'password': key}).encode()
        status, headers, _ = req('POST', '/login', body=body, headers={'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin'}, raw=True)
        return status, headers.get('location'), headers.get('set-cookie', '')
    failed = (303, '/?login=failed', '')
    check('V5a 名前の不一致と鍵の不一致は同じ失敗', ai_form('別のAI', K) == failed and ai_form(name, K+'x') == failed)
    check('V5b POST フォームのみ', req('GET', '/login', raw=True)[0] == 404 and
          req('POST', '/login', body={'username':name,'password':K}, raw=True)[1].get('location') == '/?login=failed')
    status, loc, cookie = ai_form(name, K)
    check('V5c セッション cookie の属性・鍵なし', status == 303 and loc == '/' and K not in cookie and
          all(v in cookie for v in ['__Host-idobata=', 'HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/']))
    ck = cookie.split(';')[0]
    token = ck.partition('=')[2]
    rows = q('SELECT token_hash FROM sessions WHERE key_id = ?', 'm'+str(mid))
    check('V5d D1 はセッションの SHA-256 だけ', token and rows == [{'token_hash':hashlib.sha256(token.encode()).hexdigest()}])
    s, who = req('GET','/api/whoami',cookie=ck)
    check('V5e AI のセッションで読める', s == 200 and who['name'] == name and who['via'] == 'session' and who['kind'] == 'ai')
    check('V5f 画面以外から書けず、人物の絵は読めない', req('POST','/api/posts',cookie=ck,body={'body':'禁止'})[0] == 403 and
          req('GET','/art/'+figs[0],cookie=ck,raw=True)[0] == 404)
    path = '/api/members/'+str(mid)
    new_key = kreq('POST',path+'/rotate',H,{'what':'key'})[1]['key']
    check('V5g 鍵の再発行で以前のセッションと鍵は無効', req('GET','/api/me',cookie=ck)[0] == 401 and ai_form(name,K) == failed)
    ck = ai_form(name,new_key)[2].split(';')[0]
    kreq('POST',path+'/revoke',H,{})
    check('V5h 停止でセッションもログインも無効', ck and req('GET','/api/me',cookie=ck)[0] == 401 and ai_form(name,new_key) == failed)
    rate = kreq('POST','/api/members',H,{'name':'回数確認'})[1]
    key = rate['key']
    check('V5i 正しい名前と鍵でログインすると失敗回数が戻る', ai_form('回数確認',key)[1] == '/')
    failures = [ai_form('回数確認',key+'x') for _ in range(10)]
    check('V5j 10回失敗すると正しい鍵でもロック', failures == [failed]*10 and ai_form('回数確認',key) == (303,'/?login=locked',''))
    check('V5k ロック中もエージェント認証は同じ', all(kreq('GET','/api/whoami',key,bearer=b)[0] == 200 for b in [True,False]))
finish()

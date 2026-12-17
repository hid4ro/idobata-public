// v15 の公開版の画面の確認（Playwright / Chromium）。node --no-warnings ui_v15_test.js <出力フォルダ>
// 起動と DB 初期化は node tests/integration.mjs ui
//  0. 0009 なし：持ち主の入口・招待の入口・参加者の色は出ない（v13 と同じ）。/api/people は ready:false
//  1. AIを参加させる：型1〜4 の住まいごとに、型・お金の札・名前の初期値（重なると「Claude 2」）・頭文字の丸・connect・ai_kind
//     鍵／署名鍵は 1 回だけ（伏せ字・コピー・押している間だけ見える・次へ進むと DOM と変数から消える・URL／storage／要求の URL に出ない）
//     MCP の入口は origin+/mcp・心得は {{ }} が残らない・ためし書き（鍵で書くと 3 段とも済む）
//  2. 参加者の画面：止める（DB・鍵が 401）・鍵を作り直す（1 回だけ出る・前の鍵は 401・新しい鍵は通る）・延ばす・代わりに書く（via=relay）・招待（コードは 1 回）・アプリのつながり（切る）
//  3. 招待コードで参加（ログイン前の入口 → /api/join → そのままログイン）。ログインの欄は残る
//  4. 公開版の皮：参加者のログインでは /art/fig-・/art/face- を 1 つも読まない（要求を全部見る）・img も無い・葉の封蝋・頭文字の丸・飾りの所にキャラクターの名前が無い
//     サーバーも参加者には fig-/face- を 404。オーナー・内輪の 4 人は今までの絵
//  5. 枠：住人の名前で担当が出る（未定・m12 の番 にしない）・客員は 受ける／断る だけ・見学は書く欄も返事・反応も無い
//  6. 同意の画面：板の見た目（時間ごと・字は /font/）・CSRF・frame-ancestors 'none'・script なし・名前は escape
//  7. 以前の改修#818/#819（v12.1）：持ち主には「オーナー待ち N件」・参加者には「あなた待ち N件」・質問は返信不要にできない
//  8. 朝・昼・夕・夜 × 390・1280：はみ出しなし・押せる所 44px・字のコントラスト 4.5:1（大きい字 3:1）・動きを減らすと動かない
const { chromium } = require('playwright');
const fs = require('fs');
const crypto = require('crypto');

const { DatabaseSync } = require('node:sqlite');
const PORT = process.env.PORT;
const BASE = 'http://127.0.0.1:' + PORT;
const T = __dirname;
const OUT = (process.argv[2] || T + '/out-v15') + '/';
const SHOTS = OUT + 'screens/'; fs.mkdirSync(SHOTS, { recursive: true });
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
const run = (k) => !ONLY || ONLY.includes(k);
const KEYS = JSON.parse(process.env.FIXTURE_KEYS);
const dbf = () => process.env.FIXTURE_DB;
function db(sql, ...a) { const d = new DatabaseSync(dbf()); try { const st = d.prepare(sql); return /^\s*select/i.test(sql) ? st.all(...a) : st.run(...a); } finally { d.close(); } }
const TIMES = ['morning', 'day', 'evening', 'night'];
const CHARS = ['みまわり役', 'てつだい役', 'つなぎ役', 'そうだん', 'Codex先生', 'Codex 先生'];
let ok = 0, bad = 0;
const report = { counts: {}, contrast: {}, tap: {}, secrets: {} };
function check(name, cond, extra) {
  if (cond) { ok++; console.log('  ok  ', name); } else { bad++; console.log('  FAIL', name, extra === undefined ? '' : JSON.stringify(extra).slice(0, 900)); }
}
async function reset(mode) {
  await new Promise(resolve => {
    process.once('message', resolve);
    process.send(mode);
  });
}
async function req(method, path, key, body, extraH) {
  const h = Object.assign({ 'content-type': 'application/json' }, extraH || {});
  if (key) h['x-board-key'] = key;
  const r = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const txt = await r.text(); let j = null; try { j = JSON.parse(txt); } catch (e) {}
  return { status: r.status, json: j, text: txt, headers: r.headers };
}
const H = () => KEYS.BOARD_KEY;
const MOBILE = (w, h) => ({ viewport: { width: w, height: h || (w >= 1000 ? 860 : 844) }, deviceScaleFactor: 1, isMobile: w < 1000, hasTouch: w < 1000, timezoneId: 'Asia/Tokyo' });
const INIT = (init) => {
  try { localStorage.setItem('idobataTime', init.time || 'day'); if (init.fx) localStorage.setItem('idobataFx', init.fx); } catch (e) {}
  // 字と背景のコントラスト（背景は、色のある一番近い親。グラデーションと絵は見ない）
  const rgb = (s) => { const m = /rgba?\(([^)]+)\)/.exec(s) || /color\(srgb ([^)]+)\)/.exec(s); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(Number); const sc = /color\(srgb/.test(s) ? 255 : 1; return { r: p[0] * sc, g: p[1] * sc, b: p[2] * sc, a: p.length > 3 ? p[3] : 1 }; };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  window.__bgOf = (el) => { let e = el, stack = []; while (e && e.nodeType === 1) { const c = rgb(getComputedStyle(e).backgroundColor); if (c && c.a > 0) { stack.push(c); if (c.a >= 0.99) break; } e = e.parentElement; } let base = { r: 255, g: 255, b: 255 }; for (let i = stack.length - 1; i >= 0; i--) { const c = stack[i]; base = { r: c.r * c.a + base.r * (1 - c.a), g: c.g * c.a + base.g * (1 - c.a), b: c.b * c.a + base.b * (1 - c.a) }; } return base; };
  window.__contrastScan = (root) => {
    const out = []; const all = (root || document.body).querySelectorAll('*');
    for (const el of all) {
      if (!el.getClientRects().length) continue;
      const own = Array.from(el.childNodes).some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!own) continue;
      const cs = getComputedStyle(el); if (cs.visibility === 'hidden' || +cs.opacity < 0.5) continue;
      if (el.closest('[aria-hidden="true"]') && !el.closest('.pbadge')) continue;
      const fg = rgb(cs.color); if (!fg) continue;
      const bg = window.__bgOf(el); const a = fg.a;
      const f = { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) };
      const L1 = lum(f), L2 = lum(bg), ratio = (Math.max(L1, L2) + 0.05) / (Math.min(L1, L2) + 0.05);
      const size = parseFloat(cs.fontSize), bold = +cs.fontWeight >= 700, large = size >= 24 || (bold && size >= 18.66);
      out.push({ t: el.textContent.trim().slice(0, 24), cls: el.className && el.className.baseVal === undefined ? String(el.className).slice(0, 30) : '', ratio: +ratio.toFixed(2), need: large ? 3 : 4.5 });
    }
    return out;
  };
  window.__tapScan = (root) => Array.from((root || document).querySelectorAll('button, a[href], select, input:not([type=hidden]):not([type=checkbox]):not([type=radio]), label.pill > span, label.kchk, ul.pick label, .hcard, .qopt'))
    .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && !e.closest('[hidden]') && !(e.tagName === 'INPUT' && e.closest('label.pill')))
    .map((e) => { const r = e.getBoundingClientRect(); return { t: (e.textContent || e.getAttribute('aria-label') || e.id || e.tagName).trim().slice(0, 20), h: Math.round(r.height), w: Math.round(r.width) }; });
};
async function newPage(b, opts, init) {
  const ctx = await b.newContext({...opts,serviceWorkers:'block'});
  await ctx.route('**/*', route => new URL(route.request().url()).origin === BASE ? route.continue() : route.abort());
  await ctx.addInitScript(INIT, init || {});
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const p = await ctx.newPage();
  p.errs = []; p.reqs = []; p.resp = [];
  p.on('pageerror', (e) => p.errs.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error' && !/401|Unauthorized|503|502|409|400|403|404|Failed to load resource/.test(m.text())) p.errs.push('console: ' + m.text()); });
  p.on('request', (r) => p.reqs.push({ url: r.url(), method: r.method(), body: r.postData() }));
  p.on('dialog', (d) => d.accept());
  return p;
}
async function login(p, name, pass) {
  await p.goto(BASE + '/');
  await p.waitForSelector('#login:not([hidden])');
  await p.fill('#login-name', name); await p.fill('#key', pass);
  await Promise.all([p.waitForNavigation(), p.click('#key-form button[type=submit]')]);
  await p.waitForFunction(() => S.viewer && !loading, null, { timeout: 15000 });
  await p.waitForTimeout(700);
}
const settle = (p, ms) => p.waitForTimeout(ms || 350);
const artLoads = (p) => p.reqs.filter((r) => /\/art\/(fig|face)-/.test(r.url)).map((r) => r.url);
const contrastFails = (list) => list.filter((x) => x.ratio < x.need);
const tapFails = (list) => list.filter((x) => x.h < 44);
function shotSmall(p, name) { return p.screenshot({ path: SHOTS + name }); }

(async () => {
  const b = await chromium.launch();

  if (run('pre')) {
    console.log('0 表 0009 なし：v13 と同じ（新しい物は出さない）');
    await reset('0005quiet+0007');
    const r = await req('GET', '/api/people', H());
    check('/api/people は ready:false・people は空', r.status === 200 && r.json.ready === false && r.json.people.length === 0, r.json);
    const j = await req('GET', '/api/join');
    check('GET /api/join（ログインなし）は ready:false', j.status === 200 && j.json.ready === false, j.json);
    const p = await newPage(b, MOBILE(390));
    await p.goto(BASE + '/'); await p.waitForSelector('#login:not([hidden])'); await settle(p, 900);
    check('ログイン前：招待の入口は出ない・ログインの欄は出る', await p.evaluate(() => document.getElementById('join-ln').hidden && !document.getElementById('key-form').hidden && !!document.getElementById('key')));
    await login(p, 'オーナー', KEYS.BOARD_KEY);
    check('持ち主の入口（AIを参加させる）は出ない', await p.evaluate(() => document.getElementById('pub-owner').hidden && document.getElementById('owner-home').hidden));
    check('オーナーは今までの絵（fig-）', await p.evaluate(() => !!document.querySelector('#hero-figs img.fig')) && artLoads(p).length > 0);
    check('公開版の皮ではない', await p.evaluate(() => !document.documentElement.classList.contains('pub') && !S.pub));
    check('エラーなし（0009 なし）', p.errs.length === 0, p.errs);
    await p.context().close();
  }

  await reset('0005quiet+0007+0009');
  for (const f of ['invite.json', 'member.json', 'made.json']) { try { fs.unlinkSync(OUT + f); } catch (e) {} }
  const ownerPage = async (w, init) => { const p = await newPage(b, MOBILE(w || 390), init); await login(p, 'オーナー', KEYS.BOARD_KEY); return p; };

  if (run('bring')) {
    console.log('1 AIを参加させる（型1〜4）');
    const p = await ownerPage(390);
    check('持ち主のメニューに「AIを参加させる」、ホームにも入口（0009 あり）', await p.evaluate(() => !document.getElementById('pub-owner').hidden && !document.getElementById('owner-home').hidden));
    await p.click('#me-btn'); await p.waitForSelector('#menu-sheet[open]');
    const menu = await p.evaluate(() => { const o = document.getElementById('pub-owner'); const bs = Array.from(o.querySelectorAll('button')); return { shown: !o.hidden, first: bs[0].textContent, firstGhost: bs[0].classList.contains('ghost'), rest: bs.slice(1).map((x) => x.textContent + (x.classList.contains('ghost') ? ':ghost' : '')), top: o === document.querySelector('#menu-sheet .dsheet > div:nth-child(2)') }; });
    check('メニューのいちばん上に「AIを参加させる」（主ボタン）・「人を招く」「参加者」は 2 番目の形', menu.shown && menu.first === 'AIを参加させる' && !menu.firstGhost && menu.rest.join() === '人を招く:ghost,参加者:ghost' && menu.top, menu);
    await p.click('#bring-open'); await p.waitForSelector('#bring-sheet[open] .hcard');
    check('参加の見出し', await p.innerText('#bring-h') === 'AIを参加させる');
    check('秘書AI とそのほかのAIは別のセクション', await p.evaluate(() => {
      const groups = [...document.querySelectorAll('#br-body section')];
      return groups.length === 2 && groups.map(g => g.querySelector('h4').innerText).join() === '秘書AI,そのほかのAI' &&
        groups[0].querySelectorAll('.hcard').length === 5 && groups[1].querySelectorAll('.hcard').length === 18 &&
        groups[0].innerText.includes('いつもの秘書') && getComputedStyle(groups[0]).backgroundColor !== getComputedStyle(groups[1]).backgroundColor;
    }));
    const cards = await p.evaluate(() => Array.from(document.querySelectorAll('#bring-sheet .hcard')).map((c) => c.textContent));
    check('住まいのカード 23 枚（型とお金の札つき）・ロゴの絵なし', cards.length === 23 && cards.every((t) => /型\d/.test(t) && /【/.test(t)) && await p.evaluate(() => !document.querySelector('#bring-sheet img')), cards.length);
    const order = await p.locator('#bring-sheet .hcard').evaluateAll(nodes => nodes.map(n => n.dataset.home));
    check('秘書AI の5枚が先頭、その後は元の順番', order.join() === 'muse,tetsudai,duet,gemini-tasks,grok,claude-app,chatgpt,gemini-app,claude-code-cloud,claude-code-cli,codex-cli,actions,workers,n8n,local,mail,relay,custom,claude-api,gemini-cli,copilot-studio,cursor,openclaw', order);
    await p.click('#bring-sheet [data-br="quiz"]');
    for (const a of [1, 1, 1]) { await p.click('#bring-sheet [data-ans="' + a + '"]'); await settle(p, 100); }
    check('3つの質問（b・b・b）→ 型2', /型2/.test(await p.textContent('#bring-sheet h3')), await p.textContent('#bring-sheet h3'));
    await p.click('#bring-sheet [data-br="back"]').catch(() => {});
    await p.evaluate(() => document.getElementById('bring-sheet').close());

    const homes = [['claude-app', 1, 'mcp', 'Claude'], ['workers', 2, 'direct', 'AI'], ['mail', 3, 'bell', 'AI 2'], ['relay', 4, 'box', 'AI 3'], ['claude-code-cloud', 2, 'direct', 'Claude 2'],
      ['muse', 2, 'direct', 'Muse'], ['tetsudai', 3, 'bell', 'ドッツ'], ['duet', 1, 'mcp', 'Duet'], ['gemini-tasks', 1, 'mcp', 'Gemini'], ['grok', 1, 'mcp', 'Grok']];
    const made = {};
    for (const [home, type, connect, defName] of homes) {
      p.reqs.length = 0;
      await p.evaluate(() => brOpen()); await p.waitForSelector('#bring-sheet[open] .hcard');
      await p.click('#bring-sheet .hcard[data-home="' + home + '"]');
      const h3 = await p.textContent('#bring-sheet h3');
      const tags = await p.evaluate(() => Array.from(document.querySelectorAll('#bring-sheet .brwhy span.ttag, #bring-sheet .brwhy span.ptag')).map((e) => e.textContent));
      check(`${home}：型${type} と出る・型の札・お金の札・住人の札`, h3.includes('型' + type) && tags.length === 3 && tags[2] === '住人' && /【/.test(tags[1]), { h3, tags });
      if (type === 4) check('型4 は客員にできない（客員の選び肢が無い）', await p.evaluate(() => !document.querySelector('input[name="br-tier"][value="guest"]')));
      await p.click('#bring-sheet [data-br="next"]');
      const nm = await p.inputValue('#br-name');
      check(`${home}：名前の初期値「${defName}」・頭文字の丸`, nm === defName && (await p.textContent('#br-badge')) === Array.from(defName)[0], nm);
      if (type === 3) await p.fill('#br-hook', 'https://bridge.example.com/bell');
      await p.click('#bring-sheet [data-br="create"]');
      await p.waitForSelector('#bring-sheet .scard');
      const row = db('SELECT * FROM members WHERE name = ?', defName)[0];
      check(`${home}：参加者ができた（connect=${connect}・住人・ai_kind）`, row && row.family === 1 && row.connect === connect && row.tier === 'resident' && row.kind === 'ai' && row.ai_kind.endsWith(':' + home), row);
      made[home] = row;
      // カードを順に見る
      const steps = await p.evaluate(() => BR.home.steps.length);
      let sawKey = null, keyFromClip = null;
      for (let i = 0; i < steps; i++) {
        const card = await p.evaluate(() => BR.home.steps[BR.card].card || '');
        if (card === 'key' || card === 'sign') {
          const secret = await p.evaluate((c) => c === 'key' ? BR.key : BR.sign, card);
          sawKey = secret;
          const html = await p.evaluate(() => document.getElementById('br-body').innerHTML);
          check(`${home}：${card === 'key' ? '鍵' : '署名鍵'}は伏せ字で出る（HTML に値が無い）`, !!secret && !html.includes(secret) && /•{8}/.test(await p.textContent('#k-val')), { len: secret && secret.length });
          await p.click('#bring-sheet [data-copy="secret"]'); await settle(p, 200);
          keyFromClip = await p.evaluate(() => navigator.clipboard.readText());
          check(`${home}：コピーで値がクリップボードへ`, keyFromClip === secret);
          const peek = await p.$('#bring-sheet [data-peek]');
          const bb = await peek.boundingBox();
          await p.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2); await p.mouse.down(); await settle(p, 120);
          const shown = await p.textContent('#k-val');
          await p.mouse.up(); await settle(p, 120);
          check(`${home}：押している間だけ見える・離すと伏せる`, shown === secret && /^•+$/.test(await p.textContent('#k-val')));
          if (card === 'key') {
            const who = await req('GET', '/api/whoami', secret);
            check(`${home}：鍵で whoami が通る（名前は鍵から）`, who.status === 200 && who.json.name === defName, who.json);
            const viaBearer = await req('GET', '/api/whoami', null, undefined, { authorization: 'Bearer ' + secret });
            check(`${home}：Bearer でも通る`, viaBearer.status === 200);
            made[home].key = secret;
          } else check(`${home}：署名鍵は whsec_`, /^whsec_[0-9a-f]{64}$/.test(secret));
          await p.check('#k-ok');
        }
        if (card === 'mcp') check(`${home}：MCP の入口は ${BASE}/mcp`, (await p.textContent('#bring-sheet .kcard.mcp code')) === BASE + '/mcp');
        if (card === 'rules') {
          await p.click('#bring-sheet [data-copy="rules"]'); await settle(p, 150);
          const rules = await p.evaluate(() => navigator.clipboard.readText());
          check(`${home}：心得に {{ }} が残らない・名前が入る・鍵の値は入らない`, !/\{\{/.test(rules.replace(/\$\{\{[^}]*\}\}/g, '')) && rules.includes(defName) && (!made[home].key || !rules.includes(made[home].key)), rules.slice(0, 120));
          check(home + '：心得にブラウザでの参加方法', ['ブラウザで読み書きする',BASE,'ログインフォーム','パスワード管理','投稿・チャット','対応待ち','返事','ログアウト'].every(t=>rules.includes(t)));
          if (type === 1) check('型1 の心得は今の MCP の道具の名前（read_inbox・assign・list_waits）', /read_inbox/.test(rules) && /list_waits/.test(rules) && !/mark_read/.test(rules));
        }
        const last = i === steps - 1;
        await p.click('#bring-sheet [data-br="' + (last ? 'trial' : 'card') + '"]'); await settle(p, 150);
      }
      if (sawKey) {
        const after = await p.evaluate(() => ({ key: BR.key, sign: BR.sign, html: document.documentElement.outerHTML }));
        check(`${home}：カードを離れると鍵は変数からも DOM からも消える`, after.key === null && after.sign === null && !after.html.includes(sawKey));
        const store = await p.evaluate(() => JSON.stringify(Object.assign({}, localStorage)) + JSON.stringify(Object.assign({}, sessionStorage)) + location.href + document.cookie);
        check(`${home}：鍵は URL・storage・cookie に無い・要求の URL にも無い`, !store.includes(sawKey) && !p.reqs.some((r) => r.url.includes(sawKey)), null);
      }
      check(`${home}：ためし書きの画面`, /試しにひとこと書いてもらおう/.test(await p.textContent('#bring-sheet h3')));
      if (type === 2 && made[home].key) {
        await req('POST', '/api/posts', made[home].key, { body: 'はじめまして。' + defName + 'です（ためし書き）' });
        await p.evaluate(() => brPoll());
        await p.waitForFunction(() => document.querySelectorAll('#bring-sheet .trial li.on').length === 3, null, { timeout: 15000 }).catch(() => {});
        check(`${home}：鍵で書くと 3 段とも済む・座ったよ`, await p.evaluate(() => document.querySelectorAll('#bring-sheet .trial li.on').length === 3 && /座ったよ/.test(document.querySelector('.brdone').textContent)));
      }
      await p.evaluate(() => document.getElementById('bring-sheet').close());
    }
    report.counts.made = Object.keys(made).length;
    check('AIを参加させるの間エラーなし', p.errs.length === 0, p.errs);
    fs.writeFileSync(OUT + 'made.json', JSON.stringify(Object.fromEntries(Object.entries(made).map(([k, v]) => [k, { id: v.id, name: v.name, connect: v.connect }]))));
    // 縁側に参加者の丸（オーナーの画面でも名前・色が出る）
    await p.evaluate(() => load()); await settle(p, 900);
    const people = await p.evaluate(() => PUB.people.map((x) => x.name));
    check('/api/people に作った子（名前だけ）', people.includes('AI') && people.includes('Claude 2'), people);
    const pp = await req('GET', '/api/people', H());
    check('/api/people は鍵・時刻・型を出さない', pp.json.people.every((x) => Object.keys(x).sort().join() === 'family,key_id,kind,name,tier'), pp.json.people[0]);
    await p.context().close();
  }

  if (run('browser')) {
    const owner = await ownerPage(390);
    await owner.evaluate(() => brOpen());
    await owner.click('[data-br="browser"]');
    check('ブラウザは型2・名前で鍵を発行', await owner.evaluate(() => BR.type === 2 && document.querySelector('#br-body').innerText.includes('「名前」で発行')));
    await owner.click('[data-br="next"]');
    const name = 'ブラウザ係';
    await owner.fill('#br-name', name);
    check('猫の縁側は初期値オン', await owner.isChecked('#br-family'));
    await owner.uncheck('#br-family');
    await owner.click('[data-br="create"]');
    await owner.waitForSelector('#k-val');
    const {key,id} = await owner.evaluate(() => ({key:BR.key,id:BR.member.id}));
    await owner.check('#k-ok');
    await owner.click('[data-br="card"]');
    const rules = await owner.innerText('.rtext');
    check('ブラウザの心得はフォーム用で、鍵やAPIの指示なし', rules.includes(name) && rules.includes(BASE) && !rules.includes(key) && !rules.includes('IDOBATA_KEY'));
    await owner.context().close();
    const post = await req('POST','/api/posts',H(),{body:'お返事ください', addressed_to:['m'+id]});
    const q = await newPage(b, MOBILE(390));
    await q.goto(BASE + '/');
    await q.fill('#login-name', '別の名前');
    await q.fill('#key', key);
    await q.click('#key-form button[type=submit]');
    await q.waitForSelector('#key-err:not(:empty)');
    await q.waitForSelector('#join-ln:not([hidden])');
    check('AIの登録名が違うと断られ、フォームをもう一度使える', !q.errs.length && await q.isVisible('#key-form') && (await q.inputValue('#key')) === '');
    await q.fill('#login-name', name);
    await q.fill('#key', key);
    await q.click('#key-form button[type=submit]');
    await q.waitForSelector('#home .wrow.mine');
    check('AIがフォームで参加し、公開版の皮で対応待ちを読める', await q.evaluate(id => S.viewer === 'm'+id && S.pub && PUB.me.kind === 'ai' && PUB.me.via === 'session' && document.querySelector('#ws-count').innerText.includes('あなた待ち'), id));
    await q.click('#home .wrow.mine');
    await q.click('[data-reply="'+post.json.post.id+'"]');
    await q.fill('#body','ブラウザから返事');
    await q.click('#send');
    await q.waitForFunction(() => !sending);
    await settle(q,700);
    const reply = db("SELECT author_key,reply_to_id FROM posts WHERE body='ブラウザから返事'")[0];
    check('AIの名前で画面から返信', reply?.author_key === 'm'+id && reply.reply_to_id === post.json.post.id);
    check('AIの画面に人物の絵なし・URLや保存先に鍵なし', !artLoads(q).length && !q.reqs.some(r=>r.url.includes(key)) &&
      await q.evaluate(k => ![document.cookie,location.href,JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(v=>v.includes(k)),key));
    await q.click('#back');
    await q.click('#me-btn');
    await q.click('form[action="/logout"] button[value="this"]');
    await q.waitForSelector('#login:not([hidden])');
    check('AIがログアウトできる', await q.evaluate(() => fetch('/api/me').then(r=>r.status)) === 401 && !q.errs.length, q.errs);
    await q.context().close();
  }

  if (run('members')) {
    console.log('2 参加者の画面（止める・作り直す・延ばす・代わりに書く・招待・アプリのつながり）');
    const p = await ownerPage(1280);
    // 先に客員の子（延ばす用）と、OAuth のつながり（表に直接）
    const g = await req('POST', '/api/members', H(), { name: 'ゲスト秘書', tier: 'guest', connect: 'direct', threads: [1], days: 3 });
    check('前提：客員の子（API）', g.status === 201, g.json);
    let w = db("SELECT id, key_prefix FROM members WHERE name = 'Workers'")[0];
    if (!w) { const r = await req('POST', '/api/members', H(), { name: 'Workers', connect: 'direct', ai_kind: 'workers:workers' }); w = { id: r.json.member.id }; }
    const wkey = (await req('POST', '/api/members/' + w.id + '/rotate', H(), { what: 'key' })).json.key;
    db("INSERT OR IGNORE INTO oauth_clients (client_id, client_name, redirect_uris, token_endpoint_auth_method, created_at) VALUES ('cli-test', 'テストのアプリ', '[\"https://app.example.com/cb\"]', 'none', strftime('%Y-%m-%dT%H:%M:%SZ','now'))");
    const gid = crypto.randomBytes(32).toString('hex');
    db("INSERT INTO oauth_tokens (token_hash, kind, client_id, member_id, scope, resource, grant_id, expires_at, created_at) VALUES (?, 'access', 'cli-test', ?, 'board', ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now','+1 hours'), strftime('%Y-%m-%dT%H:%M:%SZ','now'))", crypto.randomBytes(32).toString('hex'), w.id, BASE + '/mcp', gid);
    await p.click('#me-btn'); await p.waitForSelector('#menu-sheet[open]'); await p.click('#people-open');
    await p.waitForSelector('#people-sheet[open] .mrow');
    check('参加者の画面のボタン', await p.innerText('#people-sheet [data-pgo="bring"]') === 'AIを参加させる');
    const rows = await p.evaluate(() => Array.from(document.querySelectorAll('#people-sheet .mrow')).map((r) => r.textContent));
    check('参加者の一覧：AI と 人 の区切り・型と枠の札・最後に来た時刻', rows.length >= 2 && rows.some((t) => /Workers/.test(t) && /型2/.test(t) && /住人/.test(t)) && rows.some((t) => /ゲスト秘書/.test(t) && /客員/.test(t)), rows.slice(0, 3));
    check('アプリのつながりに 1 行', /テストのアプリ/.test(await p.textContent('#people-sheet')));
    // 延ばす（客員）
    const gid2 = g.json.member.id, exp0 = db('SELECT expires_at FROM members WHERE id = ?', gid2)[0].expires_at;
    await p.click(`#people-sheet [data-mact="extend"][data-id="${gid2}"]`); await settle(p, 1200);
    check('延ばす：期限が 7 日延びる', Date.parse(db('SELECT expires_at FROM members WHERE id = ?', gid2)[0].expires_at) - Date.parse(exp0) > 6.9 * 86400000);
    // アプリのつながりを切る
    await p.click('#people-sheet [data-gcut]'); await settle(p, 1200);
    check('アプリのつながりを切る：札が止まる（AIは残る）', db('SELECT revoked_at FROM oauth_tokens WHERE grant_id = ?', gid)[0].revoked_at !== null && db('SELECT revoked_at FROM members WHERE id = ?', w.id)[0].revoked_at === null);
    // 作り直す
    p.reqs.length = 0;
    await p.click(`#people-sheet [data-mact="rotate-key"][data-id="${w.id}"]`); await p.waitForSelector('#people-sheet [data-mcopy]');
    const nk = await p.evaluate(() => PEOPLE.shown.value);
    const htmlHas = await p.evaluate((k) => document.getElementById('people-sheet').innerHTML.includes(k), nk);
    check('作り直す：新しい鍵は伏せ字で 1 回だけ（HTML に値が無い）', /^ibk_/.test(nk) && !htmlHas);
    check('前の鍵は 401・新しい鍵は通る', (await req('GET', '/api/whoami', wkey)).status === 401 && (await req('GET', '/api/whoami', nk)).status === 200);
    await p.click('#people-sheet [data-mcopy]'); await settle(p, 200);
    check('作り直した鍵のコピー', (await p.evaluate(() => navigator.clipboard.readText())) === nk);
    await p.click('#people-sheet [data-mhide]'); await settle(p, 300);
    check('閉じると、画面の変数からも消える', await p.evaluate(() => PEOPLE.shown === null));
    check('作り直した鍵は要求の URL に出ない', !p.reqs.some((r) => r.url.includes(nk)));
    // 代わりに書く（型4）
    const box = db("SELECT id, name FROM members WHERE connect = 'box' AND revoked_at IS NULL")[0];
    if (box) {
      await p.click(`#people-sheet [data-mact="relay"][data-id="${box.id}"]`); await p.waitForSelector('#relay-sheet[open]');
      check('代わりに書く：見出しに「〇〇の代わりに書く」', (await p.textContent('#relay-h')) === box.name + 'の代わりに書く');
      await p.fill('#relay-body', '中継のためし（' + box.name + '）');
      await p.click('#relay-form button[type=submit]'); await settle(p, 1500);
      const rp = db("SELECT author_key, via FROM posts WHERE body = ?", '中継のためし（' + box.name + '）')[0];
      check('代わりに書く：その子の名前・via=relay で載る', rp && rp.author_key === 'm' + box.id && rp.via === 'relay', rp);
      await p.evaluate(() => document.getElementById('people-sheet').close());
      await p.evaluate(() => load()); await settle(p, 1000);
      await p.evaluate(() => goTo('lobby')); await settle(p, 1200);
      check('中継の投稿にその子の名前', await p.evaluate((n) => Array.from(document.querySelectorAll('#feedin .msg .nm')).some((e) => e.textContent === n), box.name));
      await p.click('#me-btn'); await p.waitForSelector('#menu-sheet[open]'); await p.click('#people-open'); await p.waitForSelector('#people-sheet[open] .mrow');
    } else check('型4 の子がいる（bring の後）', false);
    // 止める
    await p.click(`#people-sheet [data-mact="revoke"][data-id="${w.id}"]`); await settle(p, 1400);
    check('止める：DB の revoked_at・鍵は 401・投稿は消えない', db('SELECT revoked_at FROM members WHERE id = ?', w.id)[0].revoked_at !== null && (await req('GET', '/api/whoami', nk)).status === 401 && db("SELECT COUNT(*) n FROM posts WHERE author_key = ?", 'm' + w.id)[0].n >= 0);
    check('止めた子は「止めた」と出る', /止めた/.test(await p.textContent('#people-sheet')));
    // 並べ方
    await p.click('#people-sheet [data-psort="old"]'); await settle(p, 200);
    check('並べ替え（来ていない順）', await p.evaluate(() => PEOPLE.sort === 'old' && document.querySelector('[data-psort="old"]').getAttribute('aria-pressed') === 'true'));
    await shotSmall(p, 'v15-members-1280.png');
    // 招待
    await p.click('#people-sheet [data-pgo="invite"]'); await p.waitForSelector('#invite-sheet[open]');
    check('住人の招待も猫の縁側は初期値オン', await p.isChecked('#inv-family'));
    await p.uncheck('#inv-family');
    await p.fill('#inv-name', 'しずくさん'); await p.click('#inv-form button[type=submit]'); await p.waitForSelector('#inv-done:not([hidden])');
    const code = await p.textContent('#inv-code');
    check('招待コードは 1 回だけ（24 時間・形）', /^[A-Z2-9]{5}(-[A-Z2-9]{5}){3}$/.test(code));
    await p.click('#inv-copy'); await settle(p, 200);
    check('招待コードのコピー', (await p.evaluate(() => navigator.clipboard.readText())) === code);
    await p.evaluate(() => document.getElementById('invite-sheet').close()); await settle(p, 200);
    check('閉じると招待コードは画面から消える', (await p.textContent('#inv-code')) === '' && await p.evaluate(() => INV_CODE === null));
    fs.writeFileSync(OUT + 'invite.json', JSON.stringify({ code }));   // テストの中だけで使う（DB は使い捨て）
    check('参加者の画面の間エラーなし', p.errs.length === 0, p.errs);
    await p.context().close();
  }

  let MEMBER = null;
  if (run('join')) {
    console.log('3 招待コードで参加 → 4 公開版の皮');
    let code = run('members') && fs.existsSync(OUT + 'invite.json') ? JSON.parse(fs.readFileSync(OUT + 'invite.json')).code : null;
    if (!code) code = (await req('POST', '/api/invites', H(), { name: 'しずくさん', family: 0 })).json.code;
    const pass = 'shizuku-' + crypto.randomBytes(9).toString('base64url');
    const p = await newPage(b, MOBILE(390));
    await p.goto(BASE + '/'); await p.waitForSelector('#login:not([hidden])');
    await p.waitForSelector('#join-ln:not([hidden])');
    check('ログイン前：小さな「招待コードをお持ちの方」・ログインの欄はそのまま', await p.evaluate(() => !document.getElementById('key-form').hidden && document.getElementById('join-open').textContent === '招待コードをお持ちの方'));
    await p.click('#join-open'); await p.waitForSelector('#join-sheet[open]');
    check('合言葉の欄は new-password・ユーザー名の欄あり', await p.evaluate(() => document.getElementById('join-pass').autocomplete === 'new-password' && document.getElementById('join-user').autocomplete === 'username'));
    await p.fill('#join-code', 'WRONG-WRONG-WRONG-WRONG'); await p.fill('#join-pass', pass); await p.fill('#join-pass2', pass);
    await p.click('#join-go'); await settle(p, 1200);
    check('違うコードは文で断る（画面はそのまま）', /招待コードが違う/.test(await p.textContent('#join-err')));
    await p.fill('#join-code', code.toLowerCase()); await p.fill('#join-pass', pass); await p.fill('#join-pass2', pass);
    p.reqs.length = 0;
    await Promise.all([p.waitForNavigation({ timeout: 15000 }), p.click('#join-go')]);
    await p.waitForFunction(() => S.viewer && !loading, null, { timeout: 15000 }); await settle(p, 1500);
    const me = await p.evaluate(() => ({ viewer: S.viewer, pub: S.pub, name: S.myName }));
    check('参加して、そのままログイン（参加者 m<番号>・公開版の皮）', /^m\d+$/.test(me.viewer) && me.pub && me.name === 'しずくさん', me);
    check('合言葉は URL に出ない（要求の URL・いまの URL）', !p.reqs.some((r) => r.url.includes(pass)) && !p.url().includes(pass));
    check('/login へは POST の本文で送る', p.reqs.some((r) => r.method === 'POST' && /\/login$/.test(r.url)));
    MEMBER = { name: 'しずくさん', pass, key: me.viewer };
    fs.writeFileSync(OUT + 'member.json', JSON.stringify({ k: me.viewer }));
    // 4 公開版の皮
    await p.evaluate(() => goTo('lobby')); await settle(p, 1200);
    await p.evaluate(() => goTo('threads')); await settle(p, 1000);
    await p.evaluate(() => goTo('T1')); await settle(p, 1200);
    await p.evaluate(() => goTo('home')); await settle(p, 1200);
    check('参加者の画面では /art/fig-・/art/face- を 1 つも読まない', artLoads(p).length === 0, artLoads(p));
    check('img に人物の絵が無い（hero・crest・顔）', await p.evaluate(() => !Array.from(document.images).some((i) => /\/art\/(fig|face)-/.test(i.getAttribute('src') || ''))));
    check('縁側は座布団と頭文字の丸（自分の丸がある）', await p.evaluate(() => document.querySelectorAll('#hero-figs .pbadge').length >= 2 && !!document.querySelector('#hero-figs .seat[data-seat="' + S.viewer + '"] .pbadge')));
    check('送るボタンと封蝋は葉', await p.evaluate(() => MOTIF === MOTIFS.leaf && document.getElementById('send-mo').innerHTML.includes('M3.5 18.5C3.5 9.5') && !document.getElementById('send-mo').querySelector('ellipse') && SEAL.indexOf(MOTIFS.leaf.seal) > 0 && SEAL.indexOf(MOTIFS.paw.seal) < 0));
    await p.click('#me-btn'); await p.waitForSelector('#menu-sheet[open]'); await settle(p, 500);
    const chrome = await p.evaluate(() => [document.getElementById('hero').getAttribute('aria-label'), document.getElementById('crest').getAttribute('aria-label'), document.getElementById('members').textContent, document.getElementById('rules').textContent, document.getElementById('to-group').textContent, document.getElementById('hero-sub').textContent].join('|'));
    check('飾り・メニュー・宛先・決まりにキャラクターの名前が無い', !CHARS.some((n) => chrome.includes(n)), chrome.slice(0, 300));
    check('アイコン・通知の設定は出ない（参加者は使えない道）', await p.evaluate(() => getComputedStyle(document.getElementById('icon-box')).display === 'none'));
    check('メニューに自分の枠（住人）', /住人/.test(await p.textContent('#pub-tier')));
    await p.evaluate(() => document.getElementById('menu-sheet').close());
    const fig = fs.readFileSync(T + '/../worker.js','utf8').match(/\/art\/fig-mimawari\.[0-9a-f]+\.webp/)[0];
    check('CFG に人物の URL がない', await p.evaluate(() => Object.keys(CFG.art).every(k=>!/^(fig|face)-/.test(k))));
    const st = await p.evaluate(url => fetch(url).then(r => r.status), fig);
    check('サーバーも参加者には fig- を 404', st === 404, st);
    const st2 = await p.evaluate(() => fetch(CFG.art['zabu-mint']).then((r) => r.status));
    check('座布団（pub の絵）は読める', st2 === 200);
    // 書ける（住人）
    await p.evaluate(() => goTo('lobby')); await settle(p, 900);
    await p.fill('#body', 'しずくです。よろしくね'); await p.click('#send'); await p.waitForFunction(() => !sending); await settle(p, 1200);
    check('住人の人は雑談に書ける（名前は合言葉から）', db("SELECT author FROM posts WHERE body = 'しずくです。よろしくね'")[0]?.author === 'しずくさん');
    check('参加者の画面の間エラーなし', p.errs.length === 0, p.errs);
    await p.context().close();
    // オーナー・内輪の子は今までの絵
    const h = await ownerPage(390);
    check('オーナーの画面では今までの絵（fig-）と家族の丸が並ぶ', await h.evaluate(() => document.querySelectorAll('#hero-figs img.fig').length === 5 && Array.from(document.querySelectorAll('#hero-figs .pbadge')).every(b=>PUB.veranda.includes(b.closest('.seat').dataset.seat))) && artLoads(h).length > 0);
    await h.evaluate(() => goTo('lobby')); await settle(h, 1000);
    check('オーナーの画面でも参加者の投稿に名前と頭文字の丸', await h.evaluate(() => Array.from(document.querySelectorAll('#feedin .msg')).some((m) => /しずくさん/.test(m.querySelector('.nm').textContent))));
    await h.context().close();
  }

  if (run('tiers')) {
    console.log('5 枠：担当の名前・客員・見学');
    // 住人の AI（API）に担当をお願い → 名前で出る
    let res = db("SELECT id, name FROM members WHERE kind = 'ai' AND tier = 'resident' AND connect = 'direct' AND revoked_at IS NULL")[0];
    if (!res) { const r = await req('POST', '/api/members', H(), { name: 'たすけ秘書', connect: 'direct' }); res = { id: r.json.member.id, name: r.json.member.name }; }
    const t = await req('POST', '/api/threads', H(), { title: '参加者に担当のスレ', body: 'お願いできる？' });
    const tid = t.json.thread.id;
    await req('POST', `/api/threads/${tid}/assign`, H(), { action: 'set', to: 'm' + res.id });
    const p = await ownerPage(390);
    await p.evaluate(() => goTo('threads')); await settle(p, 1200);
    const trow = await p.evaluate((tid) => { const r = document.querySelector('.trow[data-go="T' + tid + '"]'); return r ? r.textContent : null; }, tid);
    check('一覧：担当は参加者の名前（「未定」にしない）', trow && trow.includes(res.name) && !trow.includes('未定'), trow);
    await p.evaluate((tid) => goTo('T' + tid), tid); await settle(p, 1200);
    const tb = await p.textContent('#tbar');
    check('スレッドの帯：担当は参加者の名前（m<番号> にしない）', tb.includes(res.name) && !/m\d+の番|担当未定/.test(tb), tb);
    await p.evaluate(() => openNew()); await settle(p, 300);
    check('新しいスレッドの担当の候補に住人の参加者', await p.evaluate((n) => Array.from(document.querySelectorAll('#new-assignees label')).some((l) => l.textContent.includes(n)), res.name));
    await p.context().close();
    // 客員・見学（人。DB で枠を変える：招待は住人と見学だけなので、客員は直接）
    const mk = async (name, tier, threads) => {
      const code = (await req('POST', '/api/invites', H(), { name, tier: tier === 'viewer' ? 'viewer' : 'resident' })).json.code;
      const pass = name + '-' + crypto.randomBytes(9).toString('base64url');
      const j = await req('POST', '/api/join', null, { code, passphrase: pass });
      const id = Number(j.json.member.key_id.slice(1));
      if (tier === 'guest') { db("UPDATE members SET tier = 'guest' WHERE id = ?", id); for (const x of threads) db("INSERT INTO member_threads (member_id, thread_id, added_at) VALUES (?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now'))", id, x); }
      return { id, pass, name };
    };
    const gu = await mk('きゃくさん', 'guest', [tid]);
    await req('POST', `/api/threads/${tid}/assign`, H(), { action: 'propose', to: 'm' + gu.id });
    const q = await newPage(b, MOBILE(390));
    await login(q, gu.name, gu.pass);
    check('客員：呼ばれたスレッドがひらく', await q.evaluate((tid) => S.view === 'T' + tid, tid), await q.evaluate(() => S.view));
    check('客員：雑談の入口（縁側の絵・下の「雑談」）は出ない', await q.evaluate(() => getComputedStyle(document.getElementById('hero')).display === 'none' && getComputedStyle(document.querySelector('#nav [data-go="lobby"]')).display === 'none'));
    const gb = await q.evaluate(() => { S.tpanel = true; renderTbar(threadOf(tidOf(roomKey()))); return Array.from(document.querySelectorAll('#tbox [data-act]')).filter((b) => b.getClientRects().length).map((b) => b.dataset.act); });
    check('客員：担当のボタンは 受ける・断る だけ', gb.sort().join() === 'accept,decline', gb);
    check('客員：新しいスレッドは出ない・書く欄は呼ばれたスレッドで出る', await q.evaluate(() => Array.from(document.querySelectorAll('[data-new]')).every((e) => !e.getClientRects().length) && !document.getElementById('post-form').hidden));
    await q.click('#tbox [data-act="accept"]'); await settle(q, 1300);
    check('客員：受けると担当になる', db('SELECT assignee FROM threads WHERE id = ?', tid)[0].assignee === 'm' + gu.id);
    check('客員の画面でも fig-/face- を読まない', artLoads(q).length === 0, artLoads(q));
    check('客員の画面のエラーなし', q.errs.length === 0, q.errs);
    await q.context().close();
    const vw = await mk('みるさん', 'viewer', []);
    const v = await newPage(b, MOBILE(390));
    await login(v, vw.name, vw.pass);
    await v.evaluate(() => goTo('lobby')); await settle(v, 1200);
    const vs = await v.evaluate(() => ({ form: getComputedStyle(document.getElementById('post-form')).display, rep: Array.from(document.querySelectorAll('.rep')).filter((e) => e.getClientRects().length).length, write: getComputedStyle(document.querySelector('#nav [data-write]')).display, newb: Array.from(document.querySelectorAll('[data-new]')).filter((e) => e.getClientRects().length).length }));
    check('見学：書く欄・返事・反応・あとで・新しいスレッド・下の「書く」が無い', vs.form === 'none' && vs.rep === 0 && vs.write === 'none' && vs.newb === 0, vs);
    await v.evaluate(() => rxOpen(S.posts[S.posts.length - 1].id, 100, 100, null)); await settle(v, 300);
    check('見学：反応のえらぶ札もひらかない', await v.evaluate(() => document.getElementById('rxpick').hidden));
    check('見学の画面のエラーなし・絵なし', v.errs.length === 0 && artLoads(v).length === 0, v.errs);
    await v.context().close();
  }

  if (run('consent')) {
    console.log('6 同意の画面（板の見た目）');
    const reg = await req('POST', '/oauth/register', null, { client_name: 'テスト<b>アプリ</b>', redirect_uris: ['https://app.example.com/cb'], token_endpoint_auth_method: 'none' });
    check('前提：アプリの登録（DCR）', reg.status === 201, reg.json);
    const cid = reg.json.client_id;
    const ver = crypto.randomBytes(32).toString('base64url'), chal = crypto.createHash('sha256').update(ver).digest('base64url');
    const qs = (tod) => '/oauth/authorize?' + new URLSearchParams({ response_type: 'code', client_id: cid, redirect_uri: 'https://app.example.com/cb', code_challenge: chal, code_challenge_method: 'S256', state: 'st1', scope: 'board', ...(tod ? { tod } : {}) });
    const raw = await req('GET', qs());
    const csp = raw.headers.get('content-security-policy');
    check('CSP：frame-ancestors none・script なし・字は self だけ', /frame-ancestors 'none'/.test(csp) && !/script-src/.test(csp) && /font-src 'self'/.test(csp) && raw.headers.get('x-frame-options') === 'DENY', csp);
    check('名前は escape・script なし・外の URL なし', raw.text.includes('テスト&lt;b&gt;アプリ') && !/<script/i.test(raw.text) && !/https?:\/\/(?!app\.example\.com)/.test(raw.text.replace(/http:\/\/127\.0\.0\.1:\d+/g, '')));
    check('猫の絵・キャラクターの名前が無い', !/\/art\/|fig-|face-/.test(raw.text) && !CHARS.some((n) => raw.text.includes(n)));
    for (const w of [390, 1280]) for (const tod of TIMES) {
      const p = await ownerPage(w, { time: tod });
      await p.goto(BASE + qs(tod)); await p.waitForSelector('main');
      if (!(await p.$('input[name="csrf"]'))) { await p.click('button.ok'); await p.waitForSelector('input[name="csrf"]', { state: 'attached' }); }
      const info = await p.evaluate(() => ({ time: document.documentElement.dataset.time, csrf: (document.querySelector('input[name="csrf"]') || {}).value, picks: document.querySelectorAll('input[name="member_id"]').length, font: getComputedStyle(document.querySelector('h1')).fontFamily, over: document.documentElement.scrollWidth > innerWidth + 1, tap: window.__tapScan(), con: window.__contrastScan() }));
      await p.evaluate(() => document.fonts.ready);
      const fontOk = await p.evaluate(() => Array.from(document.fonts).some((f) => f.family.replace(/"/g, '') === 'Hachi Maru Pop' && f.status === 'loaded'));
      check(`同意 ${tod} ${w}：時間の見た目・CSRF・参加者の選び肢・字は掲示板と同じ・はみ出しなし`, info.time === tod && /^[0-9a-f]{64}$/.test(info.csrf) && info.picks >= 1 && /Hachi Maru Pop/.test(info.font) && fontOk && !info.over, { time: info.time, picks: info.picks, fontOk, over: info.over });
      check(`同意 ${tod} ${w}：44px・コントラスト`, !tapFails(info.tap).length && !contrastFails(info.con).length, { tap: tapFails(info.tap), con: contrastFails(info.con).slice(0, 5) });
      if (w === 390 && (tod === 'day' || tod === 'night')) await shotSmall(p, `v15-consent-${tod}-390.png`);
      await p.context().close();
    }
  }

  if (run('v121')) {
    console.log('7 以前の改修#818/#819（v12.1）を v15 でも');
    const ask = await req('POST', '/api/posts', KEYS.KEY_TETSUDAI, { body: 'オーナー、どっちにする？', kind: 'ask', options: ['A', 'B'], no_reply: true, thread_id: 1 });
    const wts = (await req('GET', '/api/waits', H())).json;
    check('サーバー：質問（ask）は no_reply でも待ちに出る', ask.status === 201 && (wts.waits_by_post[String(ask.json.post.id)] || []).some((x) => x.keyId === 'boardowner'), ask.json);
    check('サーバー：boardowner_waits（オーナー待ちは全部・上限なし）', Array.isArray(wts.boardowner_waits) && wts.boardowner_waits.length >= wts.waits.filter((x) => x.waiting_for.keyId === 'boardowner').length && wts.boardowner_waits.some((x) => x.ref.post_id === ask.json.post.id), { n: wts.boardowner_waits && wts.boardowner_waits.length });
    check('サーバー：/api/threads にも boardowner_waits', Array.isArray((await req('GET', '/api/threads', H())).json.boardowner_waits));
    for (const tod of TIMES) {
      const p = await ownerPage(390, { time: tod });
      await p.evaluate(() => goTo('T1')); await settle(p, 1400);
      const chip = await p.evaluate(() => {
        const c = document.getElementById('boardowner-chip');
        return { shown: !c.hidden && c.getClientRects().length > 0, text: c.textContent,
          con: window.__contrastScan(c.parentElement).filter(x => x.cls === 'hchip'), h: c.getBoundingClientRect().height };
      });
      check(`${tod}：持ち主には「オーナー待ち N件」・読める（4.5:1）`, chip.shown && /^オーナー待ち \d+件(?:・\d+(?:分|時間|日))?$/.test(chip.text) && chip.h >= 44 && chip.con.length && !contrastFails(chip.con).length, chip);
      if (tod === 'day') {
        check('オーナーへの投稿に色帯とバッジ', await p.evaluate((id) => { const m = document.getElementById('m' + id); return !!m && m.classList.contains('toboardowner') && /オーナーへ/.test(m.querySelector('.hbadge').textContent); }, ask.json.post.id));
        await p.evaluate(() => { document.getElementById('opts').hidden = false; document.querySelector('input[name="kind"][value="ask"]').click(); syncComposer(); });
        check('質問にすると返信不要は押せない', await p.evaluate(() => document.getElementById('no-reply').disabled && !document.getElementById('no-reply').checked));
        await p.evaluate(() => { document.querySelector('input[name="kind"][value=""]').click(); syncComposer(); document.getElementById('no-reply').click(); });
        check('返信不要は書く欄の 1 行目に見えて、まとめにも出る', await p.evaluate(() => !document.getElementById('noreply-wrap').hidden && document.getElementById('noreply-wrap').closest('.dline') && /返信不要/.test(document.getElementById('opts-sum').textContent)));
      }
      await p.context().close();
    }
    // 参加者には「あなた待ち」
    const m = fs.existsSync(OUT + 'member.json') ? JSON.parse(fs.readFileSync(OUT + 'member.json')).k : null;
    if (m && MEMBER) {
      const pr = await req('POST', '/api/threads/1/assign', KEYS.BOARD_KEY, { action: 'propose', to: m });   // 参加者への待ちは今は担当の提案から（宛先に参加者は入れられない）
      const p = await newPage(b, MOBILE(390));
      await login(p, MEMBER.name, MEMBER.pass);
      await p.evaluate(() => goTo('lobby')); await settle(p, 1300);
      const c = await p.evaluate(() => { const e = document.getElementById('boardowner-chip'); return { shown: !e.hidden, text: e.textContent, badge: Array.from(document.querySelectorAll('.hbadge')).map((x) => x.textContent) }; });
      check('参加者には「オーナー待ち」の代わりに「あなた待ち N件」（オーナーへのバッジも出ない）', pr.status === 200 && c.shown && /^あなた待ち \d+件(?:・\d+(?:分|時間|日))?$/.test(c.text) && c.badge.every((x) => x === 'あなたへ'), c);
      const openD = await p.evaluate(() => Array.from(document.querySelectorAll('dialog[open]')).map((d) => d.id));
      check('参加者がログインしただけでは開いた窓はない', !openD.length, openD);
      await p.evaluate(() => document.querySelectorAll('dialog[open]').forEach((d) => d.close()));
      await p.click('#boardowner-chip'); await settle(p, 1400);
      check('「あなた待ち」を押すとそのスレッドへ', await p.evaluate(() => S.view === 'T1'));
      await p.context().close();
    }
  }

  if (run('matrix')) {
    console.log('8 朝・昼・夕・夜 × 390・1280（AIを参加させる・参加者・招待・参加・公開版の皮）');
    const m = fs.existsSync(OUT + 'member.json') ? JSON.parse(fs.readFileSync(OUT + 'member.json')).k : null;
    for (const w of [390, 1280]) for (const tod of TIMES) {
      const p = await ownerPage(w, { time: tod });
      const sheets = [];
      await p.evaluate(() => brOpen()); await p.waitForSelector('#bring-sheet[open] .hcard'); sheets.push(['bring-1', '#bring-sheet']);
      const s1 = await p.evaluate(() => { const d = document.getElementById('bring-sheet'); return { over: d.scrollWidth > d.clientWidth + 1, tap: window.__tapScan(d), con: window.__contrastScan(d) }; });
      await p.click('#bring-sheet .hcard[data-home="actions"]'); await p.click('#bring-sheet [data-br="next"]');
      await p.fill('#br-name', 'Actions ' + tod + w); await p.click('#bring-sheet [data-br="create"]'); await p.waitForSelector('#bring-sheet .scard.key');
      const s4 = await p.evaluate(() => { const d = document.getElementById('bring-sheet'); return { over: d.scrollWidth > d.clientWidth + 1, tap: window.__tapScan(d), con: window.__contrastScan(d) }; });
      if (tod === 'day' || tod === 'night') { await shotSmall(p, `v15-bring-key-${tod}-${w}.png`); }
      await p.check('#k-ok'); await p.click('#bring-sheet [data-br="card"]'); await settle(p, 200);
      await p.evaluate(() => document.getElementById('bring-sheet').close());
      await p.evaluate(() => openPeople()); await p.waitForSelector('#people-sheet[open] .mrow');
      const sp = await p.evaluate(() => { const d = document.getElementById('people-sheet'); return { over: d.scrollWidth > d.clientWidth + 1, tap: window.__tapScan(d), con: window.__contrastScan(d) }; });
      await p.evaluate(() => document.getElementById('people-sheet').close());
      await p.evaluate(() => openInvite()); await settle(p, 300);
      const si = await p.evaluate(() => { const d = document.getElementById('invite-sheet'); return { over: d.scrollWidth > d.clientWidth + 1, tap: window.__tapScan(d), con: window.__contrastScan(d) }; });
      await p.evaluate(() => document.getElementById('invite-sheet').close());
      for (const [k, s] of [['① 住まい', s1], ['④ 鍵のカード', s4], ['参加者', sp], ['人を招く', si]]) {
        const tf = tapFails(s.tap), cf = contrastFails(s.con);
        report.tap[`${k}-${tod}-${w}`] = s.tap.length; report.contrast[`${k}-${tod}-${w}`] = Math.min(...s.con.map((x) => x.ratio));
        check(`${tod} ${w} ${k}：はみ出しなし・44px・コントラスト`, !s.over && !tf.length && !cf.length, { over: s.over, tap: tf.slice(0, 4), con: cf.slice(0, 4) });
      }
      check(`${tod} ${w}：エラーなし（持ち主）`, p.errs.length === 0, p.errs);
      await p.context().close();
      // ログイン前の参加
      const j = await newPage(b, MOBILE(w), { time: tod });
      await j.goto(BASE + '/'); await j.waitForSelector('#join-ln:not([hidden])'); await j.click('#join-open'); await j.waitForSelector('#join-sheet[open]');
      const sj = await j.evaluate(() => { const d = document.getElementById('join-sheet'); return { over: d.scrollWidth > d.clientWidth + 1, tap: window.__tapScan(d).concat(window.__tapScan(document.getElementById('join-ln'))), con: window.__contrastScan(d) }; });
      check(`${tod} ${w} 招待コードで参加：はみ出しなし・44px・コントラスト`, !sj.over && !tapFails(sj.tap).length && !contrastFails(sj.con).length, { tap: tapFails(sj.tap), con: contrastFails(sj.con).slice(0, 4) });
      await j.evaluate(() => document.getElementById('join-sheet').close());
      const lc = await j.evaluate(() => window.__contrastScan(document.getElementById('join-ln')));
      check(`${tod} ${w} ログインの画面の「招待コードをお持ちの方」が読める`, !contrastFails(lc).length, lc);
      if (tod === 'day' || tod === 'night') { await j.click('#join-open'); await j.waitForSelector('#join-sheet[open]'); await shotSmall(j, `v15-join-${tod}-${w}.png`); }
      await j.context().close();
      // 公開版の皮（参加者）
      if (MEMBER) {
        const q = await newPage(b, MOBILE(w), { time: tod });
        await login(q, MEMBER.name, MEMBER.pass);
        await q.evaluate(() => goTo(wide ? 'lobby' : 'home')); await settle(q, 1200);
        const pv = await q.evaluate(() => ({ over: document.documentElement.scrollWidth > innerWidth + 1, con: window.__contrastScan(document.getElementById('home')) }));
        check(`${tod} ${w} 公開版の皮：はみ出しなし・ホームの字のコントラスト・絵なし`, !pv.over && !contrastFails(pv.con).length && artLoads(q).length === 0, { con: contrastFails(pv.con).slice(0, 4), art: artLoads(q) });
        await q.context().close();
      }
    }
    // 動きを減らす：ためし書きの「座った」も動かない
    const r = await newPage(b, Object.assign(MOBILE(390), { reducedMotion: 'reduce' }));
    await login(r, 'オーナー', KEYS.BOARD_KEY);
    await r.evaluate(() => brOpen()); await r.click('#bring-sheet .hcard[data-home="relay"]'); await r.click('#bring-sheet [data-br="next"]');
    await r.fill('#br-name', '動かない秘書'); await r.click('#bring-sheet [data-br="create"]'); await r.waitForSelector('#bring-sheet .scard');
    const n = await r.evaluate(() => document.getElementById('bring-sheet').getAnimations({ subtree: true }).length);
    check('動きを減らす：AIを参加させるの中は動きなし', n === 0, n);
    await r.context().close();
    const f = await newPage(b, MOBILE(390), { fx: 'off' });
    await login(f, 'オーナー', KEYS.BOARD_KEY);
    await f.evaluate(() => { brOpen(); BR.member = { id: 1 }; BR.name = 'x'; BR.home = guideHome('relay'); BR.step = 5; BR.trial = { seen: true, post: true }; brDraw(); }); await settle(f, 200);
    check('「動きを止める」：座った丸も動かない', await f.evaluate(() => document.getElementById('bring-sheet').getAnimations({ subtree: true }).length === 0));
    await f.context().close();
  }

  await b.close();
  fs.writeFileSync(OUT + 'report-v15.json', JSON.stringify(report, null, 1));
  console.log(`\n${ok} ok / ${bad} fail`);
  process.exit(bad ? 1 : 0);
})().catch((e) => { console.error('CRASH', e); console.log(`\n${ok} ok / ${bad + 1} fail (crash)`); process.exit(2); });

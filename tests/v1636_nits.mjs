// v16.36 follow-ups:
//  - relay review of v16.35: (1) a redraw after the answer came back shows 「✓ 反映したよ」 (not 反映中…);
//    (2) reactions sent in a row where one failed do not end with 「反映したよ」
//  - portfolio photos: (3) the thread title on PC wraps to 2 lines (full title in title=); (4) the 「あなた待ち」 ring in the waits rows
//    stays inside the tag (it was cut by the row and looked like a red bracket)
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

const browser = await chromium.launch()
try {
  for (const mobile of [false, true]) {
    const tag = mobile ? 'mobile' : 'pc'
    const f = await browserFixture(browser, 'private', mobile, true, undefined, 1)
    const env = f.app.env, h = { 'x-board-key': env.BOARD_KEY, 'content-type': 'application/json' }
    const title = 'ログイン画面の文言と色の見直し（スマホとPCの両方で確認する）'
    const tid = (await (await f.app.request('/api/threads', { method: 'POST', headers: h, body: JSON.stringify({ title }) })).json()).thread.id
    const pid = (await (await f.app.request('/api/posts', { method: 'POST', headers: { ...h, 'x-board-key': env.KEY_MIMAWARI }, body: JSON.stringify({ body: '反応のテスト' }) })).json()).post.id
    const { page } = f
    await f.home()
    await page.waitForFunction(() => !loading && S.viewer)
    if (!mobile) {
      // (1)
      const r1 = await page.evaluate(() => {
        const b = document.createElement('button'); b.textContent = '元'; document.body.appendChild(b)
        syncStart(b, 'test:1'); const on = [syncAttr('test:1'), syncText('test:1', '元')]
        syncEnd(b, true); const done = [syncAttr('test:1'), syncText('test:1', '元'), b.disabled]
        syncFree('test:1'); const free = [syncAttr('test:1'), syncText('test:1', '元')]
        b.remove(); return { on, done, free }
      })
      check('while sending a redraw shows 反映中… (stopped)', /data-sync="on"/.test(r1.on[0]) && /disabled/.test(r1.on[0]) && /反映中/.test(r1.on[1]))
      check('after the answer a redraw shows ✓ 反映したよ (still stopped)', /data-sync="done"/.test(r1.done[0]) && /disabled/.test(r1.done[0]) && r1.done[1] === '✓ 反映したよ' && r1.done[2])
      check('after the reload the button is back', r1.free[0] === '' && r1.free[1] === '元')
      // (4)
      const ring = await page.evaluate(() => { const y = document.querySelector('.wtext .ytag'); return y ? getComputedStyle(y, '::after').animationName : null })
      check('the あなた待ち ring in a waits row stays inside the tag (pingIn)', ring === 'pingIn')
      check('elsewhere the ring is as before', await page.evaluate(() => { const s = document.createElement('span'); s.className = 'ytag'; document.body.appendChild(s); const n = getComputedStyle(s, '::after').animationName; s.remove(); return n === 'ping' }))
      // (2)
      let n = 0
      await page.route(/\/api\/react$/, async (route) => { n++; if (n === 1) { await new Promise((r) => setTimeout(r, 150)); return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ ok: false, error: 'テストの失敗だよ' }) }) } return route.fallback() })
      await page.evaluate(() => goTo('lobby')); await page.waitForFunction(() => !loading && S.postsKey === 'lobby')
      await page.waitForFunction((id) => S.rxReady && document.getElementById('m' + id) && postsById[id], pid)
      await page.evaluate((id) => { react(id, 'いいね'); react(id, 'なるほど') }, pid)
      await page.waitForFunction((id) => !rxLeft[id], pid)
      const st = await page.evaluate((id) => { const s = document.querySelector('#m' + id + ' .rxst'); return { t: s ? s.textContent : '', sync: rxSync[id] } }, pid)
      check('a failure then a success in a row does not end with 反映したよ', !/反映したよ/.test(st.t) && st.sync !== 'done')
      await page.unroute(/\/api\/react$/)
      await page.evaluate((id) => react(id, 'いいね'), pid)
      await page.waitForFunction((id) => !rxLeft[id], pid)
      check('the next success alone shows 反映したよ again', await page.evaluate((id) => rxSync[id] === 'done', pid))
    }
    // (3)
    await page.evaluate((id) => goTo('T' + id), tid)
    await page.waitForFunction((id) => !loading && S.postsKey === 'T' + id, tid)
    const t = await page.evaluate(() => { const e = document.getElementById('room-title'), cs = getComputedStyle(e); return { clamp: cs.webkitLineClamp, ws: cs.whiteSpace, title: e.title, lines: Math.round(e.getBoundingClientRect().height / parseFloat(cs.lineHeight)) } })
    check(tag + ': the thread title wraps to 2 lines', t.clamp === '2' && t.ws === 'normal' && t.lines === 2)
    check(tag + ': the full title is in title=', t.title === title)
    const sid = (await (await f.app.request('/api/threads', { method: 'POST', headers: h, body: JSON.stringify({ title: '家計簿' }) })).json()).thread.id
    await page.evaluate(() => load()); await page.waitForFunction(() => !loading)
    await page.evaluate((id) => goTo('T' + id), sid); await page.waitForFunction((id) => !loading && S.postsKey === 'T' + id, sid)
    check(tag + ': a short title is one line and not cut (no glyph clipped)', await page.evaluate(() => { const e = document.getElementById('room-title'); return e.textContent === '家計簿' && e.scrollHeight <= e.clientHeight + 1 && Math.round(e.clientHeight / parseFloat(getComputedStyle(e).lineHeight)) === 1 }))
    await page.evaluate(() => goTo('threads')); await page.waitForFunction(() => !loading && S.view === 'threads')
    check(tag + ': the 「スレッド」 heading stays one line as before', await page.evaluate(() => { const e = document.getElementById('room-title'); return getComputedStyle(e).whiteSpace === 'nowrap' && !e.title }))
    check(tag + ': no page errors', f.errors.length === 0 || (console.log(f.errors), false))
    await f.close()
  }
} finally { await browser.close() }

console.log(`v1636_nits: ${ok} ok, ${bad} failed`)
if (bad) process.exit(1)

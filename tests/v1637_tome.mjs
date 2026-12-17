// v16.37 (owner #1877, Muse #1878 / #1889, mimawari #1886): the to-me list opened from the well bucket.
// Tapping the count (or the bucket) pours the list out; each post can be marked read, replied to and reacted to in place,
// and still opened in its room. "All read" asks nothing but shows 取り消す for a few seconds, and nothing is sent until then.
// Read marks on the server only move over posts read without a gap from the oldest; post bodies are read only when the list opens
// (GET /api/posts?ids=), never for the count.
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const SHOT = process.env.TOME_SHOTS
async function readAll(api) {
  const tl = await api('/api/threads')
  if (tl.lobby_last_id) await api('/api/read', { room: 'lobby', last_post_id: tl.lobby_last_id })
  for (const t of tl.threads) if (t.last_post_id) await api('/api/read', { room: 'thread:' + t.id, last_post_id: t.last_post_id })
}

// 1. GET /api/posts?ids=
{
  const app = await demo()
  const { env, request } = app
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, mimawari = { 'x-board-key': env.KEY_MIMAWARI }
    const call = async (path, h, body) => {
      const r = await request(path, { method: body ? 'POST' : 'GET', headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: r.status, json: await r.json().catch(() => null) }
    }
    const api = async (path, h, body) => { const r = await call(path, h, body); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
    await readAll((path, body) => api(path, owner, body))
    const a = (await api('/api/posts', mimawari, { body: '番号で読む1', addressed_to: 'オーナー' })).post.id
    const b = (await api('/api/posts', mimawari, { body: '番号で読む2' })).post.id
    const tid = (await api('/api/threads', owner, { title: '番号で読むスレ' })).thread.id
    const c = (await api('/api/posts', mimawari, { body: '番号で読む3', thread_id: tid })).post.id
    const marks0 = (await api('/api/bucket', owner)).marks
    const r = await api('/api/posts?ids=' + [a, c, b].join(','), owner)
    check('ids= returns exactly those posts, newest first', r.posts.map((p) => p.id).join() === [c, b, a].join())
    check('ids= posts carry body, thread and reactions like the feed', r.posts.every((p) => typeof p.body === 'string' && 'reactions' in p) && r.posts[0].thread_id === tid)
    check('reading by ids with a key does not move the read marks', JSON.stringify((await api('/api/bucket', owner)).marks) === JSON.stringify(marks0))
    check('ids= with nothing usable is refused (400)', (await call('/api/posts?ids=x,0', owner)).status === 400)
    const many = Array.from({ length: 60 }, (_, i) => a + i).join(',')
    check('ids= reads at most 40', (await api('/api/posts?ids=' + many, owner)).posts.every((p) => p.id < a + 40))
    const bk = await api('/api/bucket', owner)
    check('GET /api/bucket also answers floor (the oldest id it read)', Number.isInteger(bk.floor) && bk.floor > 0 && bk.floor <= Math.min(...bk.items.map((it) => it[0])))
    // a guest reads by ids only in its rooms
    const m = await api('/api/members', owner, { name: '番号の客員', kind: 'ai', tier: 'guest', threads: [tid] })
    const g = await api('/api/posts?ids=' + [a, b, c].join(','), { 'x-board-key': m.key })
    check('a guest gets only the posts of its rooms by ids', g.posts.map((p) => p.id).join() === String(c))
  } finally { app.close() }
}

// 2. the screen
for (const mobile of [true, false]) {
  const browser = await chromium.launch()
  try {
    const f = await browserFixture(browser, 'private', mobile, true, undefined, SHOT ? 2 : 1)
    const env = f.app.env
    const as = (k) => ({ 'x-board-key': k, 'content-type': 'application/json' })
    const req = async (k, path, body) => (await f.app.request(path, { method: body ? 'POST' : 'GET', headers: as(k), ...(body ? { body: JSON.stringify(body) } : {}) })).json()
    const post = async (k, body) => (await req(k, '/api/posts', body)).post.id
    const { page } = f
    const tag = mobile ? 'mobile' : 'pc'
    await readAll((path, body) => req(env.BOARD_KEY, path, body))
    await f.home()
    await page.waitForFunction(() => !loading && S.viewer && S.bucket)
    const tid = (await req(env.BOARD_KEY, '/api/threads', { title: '自分宛て一覧のテスト' })).thread.id
    const room = mobile ? {} : { thread_id: tid }
    const roomKey = mobile ? 'lobby' : 'T' + tid
    const to1 = await post(env.KEY_MIMAWARI, { body: 'オーナーへ1つめ', addressed_to: 'オーナー', ...room })
    await post(env.KEY_TETSUDAI, { body: 'ふつうの新着', ...room })
    const to2 = await post(env.KEY_TSUNAGI, { body: 'オーナーへ2つめ\n' + 'ながい本文。'.repeat(40), addressed_to: 'オーナー', ...room })
    await post(env.KEY_TETSUDAI, { body: 'もうひとつ新着', ...room })
    const to3 = await post(env.KEY_MIMAWARI, { body: 'オーナーへ3つめ', addressed_to: 'オーナー', ...room })
    await page.evaluate(() => { latestSeen.id = 0; load() }); await page.waitForFunction(() => !loading)
    const n = () => page.evaluate(() => document.getElementById('wcount').hidden ? 0 : Number(document.querySelector('#wcount b').textContent))
    check(tag + ': 5 new, the count shows 5', await n() === 5)
    check(tag + ': the count is a button', await page.evaluate(() => document.getElementById('wcount').tagName === 'BUTTON'))
    const idsReads = () => f.requests.filter((r) => r === '/api/posts' ).length
    const markRoom = mobile ? 'lobby' : 'T' + tid
    const sm = async (rm) => ((await req(env.BOARD_KEY, '/api/bucket')).marks || {})[rm || markRoom] || 0
    const m0 = await sm(), p0 = idsReads()
    // open: tap the count
    await page.evaluate(() => document.querySelector('.board').scrollIntoView({ block: 'center' }))
    await page.click('#wcount')
    await page.waitForSelector('#bk-sheet[open]')
    await page.waitForFunction(() => document.querySelectorAll('#bk-list .bk-item:not(.wait)').length === 3)
    check(tag + ': the items fly out of the well and stay while the bodies arrive', await page.evaluate(() => document.getAnimations().filter((a) => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#bk-list')).length >= 3))
    await page.evaluate(() => Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#bk-list')).map((a) => a.finished.catch(() => 0))))
    const st = () => page.evaluate(() => ({ me: Number(document.getElementById('bk-n-me').textContent), all: Number(document.getElementById('bk-n-all').textContent), ids: [...document.querySelectorAll('#bk-list [data-bk]')].map((l) => Number(l.dataset.bk)), tab: document.querySelector('[data-bktab][aria-pressed="true"]').dataset.bktab }))
    let s = await st()
    check(tag + ': opens on あなた宛て with 3 of 5, newest first', s.tab === 'me' && s.me === 3 && s.all === 5 && s.ids.join() === [to3, to2, to1].join())
    check(tag + ': bodies were read once by ids', idsReads() === p0 + 1)
    check(tag + ': a long body is clipped with ぜんぶ読む', await page.evaluate((id) => { const li = document.querySelector('[data-bk="' + id + '"]'); return li.querySelector('.bk-txt.clip') && /ぜんぶ読む/.test(li.querySelector('[data-bktxt]').textContent) }, to2))
    if (mobile) {
      const small = await page.evaluate(() => [...document.querySelectorAll('#bk-sheet button')].filter((b) => b.offsetParent && b.getBoundingClientRect().height < 44).map((b) => b.textContent.trim() + ':' + Math.round(b.getBoundingClientRect().height)))
      check(tag + ': every button in the list is at least 44px high', small.length === 0 || (console.log(small), false))
    }
    if (SHOT) await page.waitForTimeout(600), await page.screenshot({ path: '.local/v1637-list-' + tag + '.png' })
    // one read, then undo: nothing sent
    await page.click('[data-bk="' + to3 + '"] [data-bkread]')
    await page.waitForFunction((id) => !document.querySelector('[data-bk="' + id + '"]'), to3)
    s = await st()
    check(tag + ': 既読にする removes it (2 left) and the count drops to 4', s.me === 2 && s.all === 4 && await n() === 4)
    check(tag + ': 取り消す shows inside the list', await page.evaluate(() => !document.getElementById('bk-undo').hidden && /#\d+ を既読にしたよ/.test(document.getElementById('bk-undo').textContent)))
    await page.click('#bk-undo [data-undo]')
    s = await st()
    await page.waitForTimeout(300)
    check(tag + ': 取り消す brings it back and nothing was sent', s.me === 3 && await n() === 5 && await sm() === m0)
    // read the newest one and let it go: the server mark does not jump over the older unread posts
    await page.click('[data-bk="' + to3 + '"] [data-bkread]')
    await page.waitForFunction((id) => !document.querySelector('[data-bk="' + id + '"]'), to3)
    await page.evaluate(() => bkCommit())
    await page.waitForTimeout(300)
    check(tag + ': with older unread posts in the room, the server mark does not move', await sm() < to1)
    // react in place
    await page.click('[data-bk="' + to1 + '"] [data-bkrx="わかる"]')
    await page.waitForFunction((id) => { const b = document.querySelector('[data-bk="' + id + '"] [data-bkrx="わかる"]'); return b && b.getAttribute('aria-pressed') === 'true' }, to1)
    await page.waitForTimeout(400)
    const rx = (await req(env.BOARD_KEY, '/api/posts?ids=' + to1)).posts[0].reactions
    check(tag + ': a reaction from the list reaches the server', ((rx || {})['わかる'] || []).includes('boardowner'))
    // reply in place
    await page.click('[data-bk="' + to1 + '"] [data-bkreply]')
    await page.fill('#bk-ta-' + to1, '一覧から返事するよ')
    await page.click('[data-bk="' + to1 + '"] [data-bksend]')
    await page.waitForFunction((id) => !document.querySelector('[data-bk="' + id + '"]'), to1)
    const mine = (await req(env.BOARD_KEY, '/api/posts?thread=' + (mobile ? 'lobby' : tid) + '&limit=5')).posts.find((p) => p.body === '一覧から返事するよ')
    check(tag + ': the reply is a reply to that post, in its room, to its writer', mine && mine.reply_to_id === to1 && (mine.thread_id || null) === (mobile ? null : tid) && /みまわり役/.test(mine.addressed_to || ''))
    check(tag + ': the replied post leaves the list', (await st()).me === 1)
    // open in its room
    await page.click('[data-bk="' + to2 + '"] [data-bkopen]')
    await page.waitForFunction((k) => !loading && S.postsKey === k && !document.getElementById('bk-sheet').open, roomKey)
    await page.waitForFunction((id) => !!document.getElementById('m' + id), to2)
    check(tag + ': 開く goes to the room and shows the post', await page.evaluate((id) => document.getElementById('m' + id).classList.contains('flash') || !!S.flashPost, to2))
    // back home, new posts again, then all read with undo
    if (mobile) await page.evaluate(() => goTo('home')); else await page.evaluate(() => goTo('lobby'))
    await page.waitForFunction(() => !loading)
    await post(env.KEY_TSUNAGI, { body: 'あとから1', addressed_to: 'オーナー', thread_id: tid })
    await post(env.KEY_TETSUDAI, { body: 'あとから2', thread_id: tid })
    await page.evaluate(() => { S.bucketSig = null; load() }); await page.waitForFunction(() => !loading)
    const before = await n()
    check(tag + ': new posts show again', before >= 2)
    if (mobile) {
      // tapping the bucket (not the count) also opens it
      const box = await page.evaluate(() => { const r = document.getElementById('well').getBoundingClientRect(); return { x: r.left + r.width * 0.47, y: r.top + r.height * 0.55 } })
      await page.mouse.click(box.x, box.y)
    } else await page.click('#wcount')
    await page.waitForSelector('#bk-sheet[open]')
    const pour = await page.evaluate(() => ({ open: document.getElementById('bk-sheet').open, tilt: document.getElementById('wbucket').classList.contains('pour'), fly: document.getAnimations().some((a) => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#bk-list')) }))
    check(tag + ': ' + (mobile ? 'tapping the bucket' : 'clicking the count') + ' opens the list, the bucket tips and the items fly out', pour.open && pour.tilt && pour.fly)
    await page.click('[data-bktab="all"]')
    await page.waitForFunction(() => document.querySelector('[data-bktab="all"]').getAttribute('aria-pressed') === 'true')
    const t0 = await sm('T' + tid)
    await page.click('#bk-allread')
    await page.waitForFunction(() => !document.getElementById('bk-sheet').open, null, { timeout: 4000 })
    check(tag + ': ぜんぶ既読 empties the bucket and closes the list', await n() === 0 && await page.evaluate(() => document.querySelector('.board').dataset.bucket === '0'))
    check(tag + ': 取り消す shows on the page, nothing sent yet', await page.evaluate(() => !document.getElementById('undo-bar').hidden) && await sm('T' + tid) === t0)
    if (SHOT) await page.screenshot({ path: '.local/v1637-undo-' + tag + '.png' })
    await page.click('#undo-bar [data-undo]')
    check(tag + ': 取り消す after ぜんぶ既読 brings the count back', await n() === before)
    await page.click('#wcount'); await page.waitForSelector('#bk-sheet[open]')
    await page.click('[data-bktab="all"]')
    await page.click('#bk-allread')
    await page.waitForFunction(() => !document.getElementById('bk-sheet').open, null, { timeout: 4000 })
    await page.evaluate(() => bkCommit()); await page.waitForTimeout(400)
    check(tag + ': after the undo time the read marks are sent', await sm('T' + tid) > t0)
    await page.reload(); await page.waitForFunction(() => !loading && S.viewer && S.bucket)
    check(tag + ': after reloading the bucket stays empty', await n() === 0)
    // reduced motion: it still opens and works
    await post(env.KEY_MIMAWARI, { body: '動きなしの一覧', addressed_to: 'オーナー', thread_id: tid })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.evaluate(() => { S.bucketSig = null; load() }); await page.waitForFunction(() => !loading)
    await page.click('#wcount'); await page.waitForSelector('#bk-sheet[open]')
    await page.waitForFunction(() => document.querySelectorAll('#bk-list .bk-item:not(.wait)').length === 1)
    const still = await page.evaluate(() => { const b = document.getElementById('wbucket'); return { tilt: b.classList.contains('pour'), anim: getComputedStyle(b).animationName, fly: document.getAnimations().filter((a) => a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('#bk-list')).length } })
    check(tag + ': reduced motion: the list opens with the post, the bucket does not tip and nothing flies', !still.tilt && still.anim === 'none' && still.fly === 0)
    if (mobile) {
      // reduced motion: tapping the bucket still opens the list
      await page.evaluate(() => document.getElementById('bk-sheet').close())
      const wb = await page.evaluate(() => { const r = document.getElementById('well').getBoundingClientRect(); return { x: r.left + r.width * 0.47, y: r.top + r.height * 0.55 } })
      await page.mouse.click(wb.x, wb.y)
      check(tag + ': reduced motion: tapping the bucket also opens the list', await page.waitForSelector('#bk-sheet[open]', { timeout: 3000 }).then(() => true, () => false))
    }
    await page.keyboard.press('Escape')
    check(tag + ': no page errors', f.errors.length === 0 || (console.log(f.errors), false))
  } finally { await browser.close() }
}

console.log(`v1637_tome: ${ok} ok, ${bad} failed`)
if (bad) process.exit(1)

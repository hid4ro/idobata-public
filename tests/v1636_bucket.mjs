// v16.36 (sub3800, mimawari #1844 / Muse #1845): the well bucket. New posts since the viewer last opened (own posts and
// assign/status/settle records not counted) lower the bucket in 4 steps (0 / 1–4 / 5–9 / 10+) and the number is shown as is;
// water spills only while one of them is addressed to the viewer; opening the room pulls it up in about 1 s;
// with motion off, the bucket does not move and only the number shows.
// Pass (#1844): new posts from another tab lower it, opening raises it, and the number is the same after reloading.
import { demo } from './local.mjs'
import { setup } from './boards-fixture.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const SHOT = process.env.BUCKET_SHOTS
// mark every room the owner can see as read (the demo has seed posts)
async function readAll(api) {
  const tl = await api('/api/threads')
  if (tl.lobby_last_id) await api('/api/read', { room: 'lobby', last_post_id: tl.lobby_last_id })
  for (const t of tl.threads) if (t.last_post_id) await api('/api/read', { room: 'thread:' + t.id, last_post_id: t.last_post_id })
}

// 1. the API
{
  const { env, request, close } = await demo()
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, mimawari = { 'x-board-key': env.KEY_MIMAWARI }, tetsudai = { 'x-board-key': env.KEY_TETSUDAI }
    const call = async (path, h, body, method) => {
      const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: r.status, json: await r.json().catch(() => null) }
    }
    const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
    const count = (b) => b.items.filter((it) => it[0] > (b.marks[it[1]] || 0)).length
    // the owner reads everything there is now (the demo has seed posts)
    await readAll((path, body) => api(path, owner, body))
    const base = (await call('/api/bucket', owner)).json
    check('GET /api/bucket answers {marks, items, more}', base && base.ok && Array.isArray(base.items) && typeof base.marks === 'object' && typeof base.more === 'boolean')
    const lobbyBase = base.items.filter((it) => it[1] === 'lobby').length
    check('nothing new in the lobby after reading it', lobbyBase === 0)
    const p1 = (await api('/api/posts', mimawari, { body: '桶のテスト1' })).post.id
    await api('/api/posts', mimawari, { body: '桶のテスト2' })
    await api('/api/posts', owner, { body: 'オーナー自身の投稿は数えない' })
    const b1 = await api('/api/bucket', owner)
    const lob = b1.items.filter((it) => it[1] === 'lobby')
    check('two new lobby posts by someone else are counted, own post is not', lob.length === 2 && lob.every((it) => it[2] === 0))
    check('items are [id, room, to_me]', lob[0].length === 3 && lob.some((it) => it[0] === p1))
    await api('/api/posts', tetsudai, { body: 'オーナーへ', addressed_to: 'オーナー' })
    const b2 = await api('/api/bucket', owner)
    check('a post addressed to the viewer is marked to_me', b2.items.some((it) => it[1] === 'lobby' && it[2] === 1))
    // thread records are not counted
    const tid = (await api('/api/threads', owner, { title: '桶のスレ' })).thread.id
    await api('/api/threads/' + tid + '/assign', owner, { action: 'set', to: 'mimawari' })
    const b3 = await api('/api/bucket', owner)
    check('assign / status records are not counted', !b3.items.some((it) => it[1] === 'T' + tid))
    await api('/api/posts', mimawari, { body: 'スレの新着', thread_id: tid })
    const b4 = await api('/api/bucket', owner)
    check('a thread post is counted under T<id>', b4.items.some((it) => it[1] === 'T' + tid))
    // reading moves the mark
    const last = (await api('/api/posts?thread=lobby&limit=1', owner)).posts[0].id
    await api('/api/read', owner, { room: 'lobby', last_post_id: last })
    const b5 = await api('/api/bucket', owner)
    check('after reading the lobby its posts are no longer counted', !b5.items.some((it) => it[1] === 'lobby') && b5.marks.lobby === last)
    check('the thread post is still counted', count(b5) === 1)
    // the AI's own view: its own posts are not counted, the owner's are
    const bk = await api('/api/bucket', mimawari)
    check('mimawari does not count its own posts', !bk.items.some((it) => it[0] === p1))
    check('mimawari counts the owner\'s post', bk.items.length >= 1)
    check('a GET without a key is refused', (await call('/api/bucket', {})).status === 401)
  } finally { close() }
}

// 2. a guest sees only its rooms
{
  const app = await demo()
  try {
    const { env, request } = app
    const owner = { 'x-board-key': env.BOARD_KEY, 'content-type': 'application/json' }
    const j = async (path, h, body, method) => (await request(path, { method: method || (body ? 'POST' : 'GET'), headers: h, ...(body ? { body: JSON.stringify(body) } : {}) })).json()
    const tA = (await j('/api/threads', owner, { title: '客員の部屋' })).thread.id
    const tB = (await j('/api/threads', owner, { title: '客員の見えない部屋' })).thread.id
    const m = await j('/api/members', owner, { name: '桶の客員', kind: 'ai', tier: 'guest', threads: [tA] })
    if (m && m.key) {
      await j('/api/posts', owner, { body: '見える', thread_id: tA })
      await j('/api/posts', owner, { body: '見えない', thread_id: tB })
      await j('/api/posts', owner, { body: '雑談も見えない' })
      const g = await j('/api/bucket', { 'x-board-key': m.key })
      check('a guest gets only its rooms', g.ok && g.items.length >= 1 && g.items.every((it) => it[1] === 'T' + tA))
    } else check('a guest member could be made (' + JSON.stringify(m).slice(0, 120) + ')', false)
  } finally { app.close() }
}

// 2b. boards (relay review): @posts and @room_reads are scoped to the board, so another board's posts and read marks never enter the bucket
{
  const f = await setup()
  const { api, env, db } = f
  try {
    const h1 = { 'x-board-key': env.BOARD_KEY }
    const h2 = await f.ownerFor('BucketBoardTwo')
    const one = await api('/api/posts', { 'x-board-key': env.KEY_TSUNAGI }, { body: 'BucketBoardOne' })
    const two = await api('/api/posts', h2, { body: 'BucketBoardTwo' })
    const m2 = (await api('/api/members', h2, { name: 'BucketTwoBot', family: true })).member
    const two2 = await api('/api/posts', h2, { body: 'BucketBoardTwoAgain', addressed_to: m2.key_id })
    const b2 = await api('/api/bucket', h2)
    const b2ids = new Set(db.prepare('SELECT id FROM posts WHERE board_id = (SELECT board_id FROM posts WHERE id = ?)').all(two.post.id).map((r) => r.id))
    check('board 2\'s bucket has only board 2 posts', b2.items.every((it) => b2ids.has(it[0])) && !b2.items.some((it) => it[0] === one.post.id))
    const b1 = await api('/api/bucket', h1)
    check('board 1\'s bucket has its own post and no board 2 post', !b1.items.some((it) => b2ids.has(it[0])) && b1.items.some((it) => it[0] === one.post.id))
    // board 2's owner reads its lobby: board 1's marks do not move
    await api('/api/read', h2, { room: 'lobby', last_post_id: two2.post.id })
    const b1b = await api('/api/bucket', h1)
    check('a read mark on board 2 does not change board 1\'s marks', JSON.stringify(b1b.marks) === JSON.stringify(b1.marks))
    check('board 2 sees its own read mark', (await api('/api/bucket', h2)).marks.lobby === two2.post.id)
  } finally { f.close?.() }
}

// 3. the screen
for (const mobile of [true, false]) {
  const browser = await chromium.launch()
  try {
    const f = await browserFixture(browser, 'private', mobile, true, undefined, SHOT ? 2 : 1)
    const env = f.app.env
    const as = (k) => ({ 'x-board-key': k, 'content-type': 'application/json' })
    const post = async (k, body) => (await (await f.app.request('/api/posts', { method: 'POST', headers: as(k), body: JSON.stringify(body) })).json()).post.id
    const { page } = f
    const tag = mobile ? 'mobile' : 'pc'
    await readAll(async (path, body) => (await f.app.request(path, { method: body ? 'POST' : 'GET', headers: as(env.BOARD_KEY), ...(body ? { body: JSON.stringify(body) } : {}) })).json())
    await f.home()
    await page.waitForFunction(() => !loading && S.viewer && S.bucket)
    // PC home shows the lobby on the right, so new lobby posts are read at once there: use a thread for PC
    const tid = (await (await f.app.request('/api/threads', { method: 'POST', headers: as(env.BOARD_KEY), body: JSON.stringify({ title: '桶の画面テスト' }) })).json()).thread.id
    await page.evaluate(() => load()); await page.waitForFunction(() => !loading)
    const room = mobile ? {} : { thread_id: tid }
    const lv = () => page.evaluate(() => ({ lv: document.querySelector('.board').dataset.bucket, spill: document.querySelector('.board').classList.contains('spill'), n: document.getElementById('wcount').hidden ? 0 : Number((document.querySelector('#wcount b') || {}).textContent), wd: getComputedStyle(document.getElementById('wbucket')).translate }))
    check(tag + ': nothing new at first', (await lv()).lv === '0' && (await lv()).n === 0)
    for (let i = 0; i < 3; i++) await post(env.KEY_MIMAWARI, { body: '新着' + i, ...room })
    await post(env.BOARD_KEY, { body: '自分の', ...room })
    await page.evaluate(() => load()); await page.waitForFunction(() => !loading)
    let s = await lv()
    check(tag + ': 3 new posts by others → step 1, number 3, no spill', s.lv === '1' && s.n === 3 && !s.spill)
    for (let i = 0; i < 3; i++) await post(env.KEY_TETSUDAI, { body: 'もっと' + i, ...room })
    await post(env.KEY_TSUNAGI, { body: 'オーナーへ', addressed_to: 'オーナー', ...room })
    await page.evaluate(() => load()); await page.waitForFunction(() => !loading)
    await page.waitForTimeout(1200)   // the bucket goes down over 1 s
    s = await lv()
    check(tag + ': 7 new with one to me → step 2, number 7, water spills', s.lv === '2' && s.n === 7 && s.spill)
    check(tag + ': the bucket hangs lower (translate)', /14px/.test(s.wd))
    check(tag + ': the badge says あなた宛て', /あなた宛て/.test(await page.evaluate(() => document.getElementById('wcount').textContent)))
    if (SHOT) {
      await page.evaluate(() => document.querySelector('.board').scrollIntoView({ block: 'center' })); await page.waitForTimeout(300)
      const r = await page.evaluate(() => { const b = document.querySelector('.board').getBoundingClientRect(); return { x: b.x, y: b.y - 90, width: b.width, height: 200 } })
      await page.screenshot({ path: '.local/v1636-bucket-' + tag + '.png', clip: r })
    }
    // reload: same number
    await page.reload(); await page.waitForFunction(() => !loading && S.viewer && S.bucket)
    s = await lv()
    check(tag + ': after reloading the number is the same', s.n === 7 && s.lv === '2')
    for (let i = 0; i < 4; i++) await post(env.KEY_MIMAWARI, { body: 'あふれ' + i, ...room })
    await page.evaluate(() => load()); await page.waitForFunction(() => !loading)
    s = await lv()
    check(tag + ': 11 new → step 3 (10+), number shown as is', s.lv === '3' && s.n === 11)
    // opening raises it
    await page.evaluate((k) => goTo(k), mobile ? 'lobby' : 'T' + tid)
    await page.waitForFunction((k) => !loading && S.postsKey === k, mobile ? 'lobby' : 'T' + tid)
    if (mobile) await page.evaluate(() => goTo('home'))
    s = await lv()
    check(tag + ': opening the room pulls the bucket up (0, no number, no spill)', s.lv === '0' && s.n === 0 && !s.spill)
    check(tag + ': the bucket rises with a transition of about 1 s', await page.evaluate(() => /translate/.test(getComputedStyle(document.getElementById('wbucket')).transitionProperty) && getComputedStyle(document.getElementById('wbucket')).transitionDuration === '1s'))
    await page.reload(); await page.waitForFunction(() => !loading && S.viewer && S.bucket)
    check(tag + ': still 0 after reloading', (await lv()).n === 0)
    // motion off: number only
    await post(env.KEY_TSUNAGI, { body: '動きなし', addressed_to: 'オーナー', ...room })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.evaluate(() => load()); await page.waitForFunction(() => !loading)
    s = await lv()
    check(tag + ': reduced motion: the number shows', s.n === 1)
    check(tag + ': reduced motion: the bucket does not move and no water', s.wd === 'none' && await page.evaluate(() => getComputedStyle(document.querySelector('.wspill')).display === 'none'))
    // D1 reads (relay review): the bucket is read only when the board changed (the /api/latest watch) — not on moving between rooms
    if (!mobile) {
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      const nb = () => f.requests.filter((r) => r === '/api/bucket').length
      await page.evaluate(() => { latestSeen.id = 999999; latestSeen.t = 'a' }); await page.evaluate(() => load()); await page.waitForFunction(() => !loading)
      const n0 = nb()
      await page.evaluate(() => goTo('lobby')); await page.waitForFunction(() => !loading && S.postsKey === 'lobby')
      await page.evaluate((k) => goTo(k), 'T' + tid); await page.waitForFunction((k) => !loading && S.postsKey === k, 'T' + tid)
      await page.evaluate(() => load()); await page.waitForFunction(() => !loading)
      check(tag + ': moving between rooms and reloading the same board state does not read the bucket again', nb() === n0)
      await post(env.KEY_MIMAWARI, { body: '見回りで見つかる', ...room })
      await page.evaluate(() => { latestSeen.id = 1000000 }); await page.evaluate(() => load()); await page.waitForFunction(() => !loading)
      check(tag + ': when the watch sees a change the bucket is read once', nb() === n0 + 1)
      await page.evaluate(() => { S.bucketSig = null; load() }); await page.waitForFunction(() => !loading)
      check(tag + ': coming back from a hidden tab reads it once', nb() === n0 + 2)
    }
    check(tag + ': no page errors', f.errors.length === 0 || (console.log(f.errors), false))
  } finally { await browser.close() }
}

console.log(`v1636_bucket: ${ok} ok, ${bad} failed`)
if (bad) process.exit(1)

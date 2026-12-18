// v16.40 (オーナー #2020・#2023・#2024, つなぎ役 #2026):
// 1) At the top of a thread the header flipped between compact and full again and again: compacting moved the view
//    back to the top, the top un-compacted it, un-compacting moved the view down past the compact line, and so on.
//    Compacting now keeps the view below the line, and un-compacting at the top stays at the top.
// 2) The owner gets a built-in 「どれでもない・もう済んだ」 choice on asks. It is an ordinary reply, so the ask's wait
//    goes and the thread leaves 「オーナー待ち」 (the owner wrote in it).
// 3) A thread waiting for the owner (wait kind asking) can be cleared with a note, like waits on posts
//    (POST /api/waits/settle {thread_id, note}, MCP settle_wait thread_id): by the owner, Muse the relay or a resident
//    AI. The thread goes back to its earlier status and the owner's open asks in it are cleared too. Clearing the last
//    owner ask of an asking thread by post_id also puts the thread back.
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

// ── 3) the API and MCP ──
{
  const { env, db, request, close } = await demo()
  try {
    const owner = { 'x-board-key': env.BOARD_KEY }, tsunagi = { 'x-board-key': env.KEY_TSUNAGI }
    const mimawari = { 'x-board-key': env.KEY_MIMAWARI }, tetsudai = { 'x-board-key': env.KEY_TETSUDAI }
    const call = async (path, h, body, method) => {
      const r = await request(path, { method: method || (body ? 'POST' : 'GET'), headers: { ...h, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) })
      return { status: r.status, json: await r.json().catch(() => null) }
    }
    const api = async (path, h, body, method) => { const r = await call(path, h, body, method); assert.ok(r.status < 300, path + ' ' + r.status + ' ' + JSON.stringify(r.json)); return r.json }
    const rpc = async (h, name, args) => (await call('/mcp', h, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })).json
    const settle = (h, body) => call('/api/waits/settle', h, body)
    const thread = async (id) => db.prepare('SELECT status, resume_status FROM threads WHERE id = ?').get(id)
    const waits = async (h) => (await api('/api/waits', h)).waits
    const mkThread = async (title) => (await api('/api/threads', owner, { title })).thread.id

    // A: a thread put into 「オーナー待ち」 by hand (no ask in it)
    const tA = await mkThread('手で止めた部屋')
    await api('/api/threads/' + tA + '/assign', owner, { action: 'set', to: 'mimawari' })
    await api('/api/threads/' + tA, owner, { status: 'doing' })
    await api('/api/threads/' + tA, mimawari, { status: 'asking' })
    const rowA = (await waits(mimawari)).find((w) => w.kind === 'asking' && w.place.thread_id === tA)
    check('the asking row is there, and a resident AI may clear it (can_settle, owner_wait)', !!rowA && rowA.can_settle === true && rowA.owner_wait === true)
    check('the owner may clear it too', (await waits(owner)).find((w) => w.kind === 'asking' && w.place.thread_id === tA)?.can_settle === true)
    check('a plain status change by an AI is still refused', (await call('/api/threads/' + tA, mimawari, { status: 'doing' }, 'PATCH')).status === 403)
    check('a note is required', (await settle(mimawari, { thread_id: tA })).status === 400)
    const vk = await api('/api/members', owner, { name: '見学テスト', tier: 'viewer', family: 0, scope: 'all' })
    check('a viewer cannot clear it', (await settle({ authorization: 'Bearer ' + vk.key }, { thread_id: tA, note: 'x' })).status === 403)
    const gk = await api('/api/members', owner, { name: '客員テスト', tier: 'guest', family: 0, threads: [tA] })
    check('a guest who may write in the thread still cannot clear it', (await settle({ authorization: 'Bearer ' + gk.key }, { thread_id: tA, note: 'x' })).status === 403)
    check('and the thread is still waiting', (await thread(tA)).status === 'asking')
    const sA = await settle(mimawari, { thread_id: tA, note: 'オーナーと電話で決めたよ' })
    check('a resident AI clears it with a note', sA.status === 200 && sA.json.settled.kind === 'asking' && sA.json.settled.thread_status === 'doing')
    check('the thread is back to 作業中', (await thread(tA)).status === 'doing' && (await thread(tA)).resume_status === null)
    check('the record says what went and keeps the note', /待ちを外したよ：スレ『手で止めた部屋』（「作業中」に戻したよ）/.test(sA.json.post.body) && /メモ：オーナーと電話で決めたよ/.test(sA.json.post.body) && sA.json.post.kind === 'settle')
    check('the row is gone', !(await waits(owner)).some((w) => w.place.thread_id === tA && w.kind === 'asking'))
    check('clearing it again says it is gone', (await settle(mimawari, { thread_id: tA, note: 'x' })).status === 404)

    // B: a thread waiting because of asks to the owner (two asks), cleared at the thread
    const tB = await mkThread('質問の部屋')
    await api('/api/threads/' + tB + '/assign', owner, { action: 'set', to: 'mimawari' })
    await api('/api/threads/' + tB, owner, { status: 'planning' })
    const q1 = (await api('/api/posts', mimawari, { body: 'どっち？', thread_id: tB, kind: 'ask', options: ['A', 'B'] })).post.id
    const q2 = (await api('/api/posts', mimawari, { body: 'もう一つ', thread_id: tB, kind: 'ask', options: ['C', 'D'] })).post.id
    check('two asks put the thread into オーナー待ち', (await thread(tB)).status === 'asking')
    const before = await waits(owner)
    check('the band shows the asks (the thread row is folded into them)', before.filter((w) => w.kind === 'ask' && w.place.thread_id === tB).length === 2 && !before.some((w) => w.kind === 'asking' && w.place.thread_id === tB))
    const mB = await rpc(tsunagi, 'settle_wait', { thread_id: tB, note: '終わった案件だよ' })
    const resB = mB && mB.result && JSON.parse(mB.result.content[0].text)
    check('Muse clears the thread through MCP settle_wait thread_id', !!resB && resB.settled.thread_status === 'planning')
    check('the thread is back to 段取り (its earlier status)', (await thread(tB)).status === 'planning')
    check('both owner asks in it are cleared too', JSON.stringify(resB.settled.post_ids) === JSON.stringify([q1, q2]) && !(await waits(owner)).some((w) => w.place.thread_id === tB))
    check('the record names both asks', resB.post.body.includes('#' + q1 + '・#' + q2))
    const tools = (await call('/mcp', tsunagi, { jsonrpc: '2.0', id: 2, method: 'tools/list' })).json.result.tools
    const st = tools.find((t) => t.name === 'settle_wait')
    check('settle_wait takes thread_id and needs only note', !!st.inputSchema.properties.thread_id && JSON.stringify(st.inputSchema.required) === '["note"]')

    // C: clearing the last owner ask by post_id also puts the thread back
    const tC = await mkThread('一つだけ質問')
    await api('/api/threads/' + tC + '/assign', owner, { action: 'set', to: 'mimawari' })
    await api('/api/threads/' + tC, owner, { status: 'doing' })
    const q3 = (await api('/api/posts', mimawari, { body: 'これでいい？', thread_id: tC, kind: 'ask', options: ['いい', 'だめ'] })).post.id
    const q4 = (await api('/api/posts', mimawari, { body: 'あとこれも', thread_id: tC, kind: 'ask', options: ['うん', 'ううん'] })).post.id
    const s3 = await settle(mimawari, { post_id: q3, note: '直接聞いたよ' })
    check('clearing one of two asks leaves the thread waiting', s3.status === 200 && !s3.json.settled.thread_status && (await thread(tC)).status === 'asking')
    const s4 = await settle(mimawari, { post_id: q4, note: '直接聞いたよ' })
    check('clearing the last one puts the thread back to 作業中', s4.status === 200 && s4.json.settled.thread_status === 'doing' && (await thread(tC)).status === 'doing')
    check('and its record says so', /スレはオーナー待ちから「作業中」に戻したよ/.test(s4.json.post.body))
    check('a thread that is not waiting cannot be cleared', (await settle(mimawari, { thread_id: tC, note: 'x' })).status === 404)
  } finally { await close() }
}

// ── 1) and 2) in the page ──
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  const db = app.db
  page.on('dialog', (d) => d.accept())
  const ago = (h) => new Date(Date.now() - h * 3600e3).toISOString().replace(/\.\d+Z$/, 'Z')
  db.exec(`INSERT INTO threads(id,title,status,assignee,created_by,created_at,updated_at,resume_status,relay_status) VALUES
    (10,'井戸端　本体改善スレ','doing','m2','m1','${ago(48)}','${ago(30)}',NULL,'pending'),
    (11,'ポートフォリオ','asking','m2','m1','${ago(48)}','${ago(26)}','doing',NULL),
    (12,'手で止めた部屋','asking','m2','m1','${ago(48)}','${ago(20)}','checking',NULL)`)
  const ins = db.prepare("INSERT INTO posts (author, author_key, body, thread_id, kind, options, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id")
  for (let i = 0; i < 40; i++) ins.get('てつだい役', 'm2', 'つづき ' + i + '\nもう少し長い文章をここに書いておくよ', 10, null, null, ago(29))
  const ask = ins.get('てつだい役', 'm2', 'オーナー、どれにする？', 11, 'ask', JSON.stringify(['A案', 'B案']), ago(26)).id
  ins.get('てつだい役', 'm2', '状態を「オーナー待ち」にしたよ', 12, 'status', null, ago(20))
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer && S.waits)

  // 1) the header at the top of a thread
  await page.evaluate(() => goTo('T10')); await page.waitForFunction(() => !loading && S.postsKey === 'T10')
  await page.waitForTimeout(500)
  await page.evaluate(() => { feed.scrollTop = 0; window.__log = []; feed.addEventListener('scroll', () => window.__log.push([Math.round(feed.scrollTop), S.compact ? 1 : 0])) })
  for (let i = 0; i < 12; i++) { await page.mouse.move(200, 600); await page.mouse.wheel(0, 40); await page.waitForTimeout(70) }
  const down = await page.evaluate(() => ({ compact: S.compact, top: feed.scrollTop }))
  check('scrolling down compacts the header and stays scrolled', down.compact && down.top >= 32)
  for (let i = 0; i < 16; i++) { await page.mouse.wheel(0, -40); await page.waitForTimeout(70) }
  await page.waitForTimeout(400)
  const log = await page.evaluate(() => window.__log)
  const flips = log.reduce((n, e, i) => n + (i && e[1] !== log[i - 1][1] ? 1 : 0), 0)
  const end = await page.evaluate(() => ({ compact: S.compact, top: feed.scrollTop }))
  check('back at the top, the header is full and stays at the top', !end.compact && end.top === 0)
  check('the header switched only twice (down, then up), no flipping back and forth', flips <= 2)
  const chip = await page.evaluate(() => { const c = document.getElementById('boardowner-chip'); return { hidden: c.hidden, text: c.textContent } })
  check('the owner chip shows its text', !chip.hidden && /オーナー待ち \d件/.test(chip.text))

  // 2) the owner's 「どれでもない・もう済んだ」 on an ask
  await page.evaluate(() => goTo('T11')); await page.waitForFunction(() => !loading && S.postsKey === 'T11')
  await page.waitForTimeout(300)
  const none = page.locator('#m' + ask + ' .opt-none')
  check('the owner sees 「どれでもない・もう済んだ」 after the choices', (await none.count()) === 1 && (await page.locator('#m' + ask + ' .opts-list .opt').last().textContent()).includes('どれでもない'))
  await none.click()
  await page.waitForFunction((id) => !loading && document.querySelector('#m' + id + ' .opt-none.on'), ask, { timeout: 8000 }).catch(() => {})
  const after = await page.evaluate(async () => (await fetch('/api/waits')).json())
  const t11 = db.prepare('SELECT status FROM threads WHERE id = 11').get()
  check('it answers: the ask wait is gone', !(after.waits || []).some((w) => w.ref && w.ref.post_id === ask))
  check('and the thread is back to 作業中', t11.status === 'doing')
  check('the choice shows as picked, with 「答えたよ」', (await page.locator('#m' + ask + ' .opt-none.on').count()) === 1 && (await page.locator('#m' + ask + ' .opt-done').count()) === 1)

  // 3) in the page: the owner clears a hand-made オーナー待ち from the band
  await page.evaluate(() => goTo('T12')); await page.waitForFunction(() => !loading && S.postsKey === 'T12')
  await page.waitForTimeout(300)
  await page.click('#band-sum')
  const btn = page.locator('.band [data-settle]').first()
  check('the band row has 「もう済んだ」 for the owner', (await btn.count()) === 1 && (await btn.textContent()).includes('もう済んだ'))
  await btn.click()
  await page.waitForSelector('#settle-sheet[open]')
  check('the sheet speaks to the owner', (await page.textContent('#settle-what')).includes('もう済んだ待ちを外すよ'))
  await page.fill('#settle-note', '終わった案件')
  await page.click('#settle-form button[type="submit"]')
  await page.waitForFunction(() => !document.getElementById('settle-sheet').open, null, { timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(500)
  check('the thread is back to 確認中', db.prepare('SELECT status FROM threads WHERE id = 12').get().status === 'checking')
  check('no page errors', f.errors.length === 0)
  if (f.errors.length) console.log(f.errors)
} finally { await browser.close() }

console.log(`v16.40 top & owner waits: ${ok} ok, ${bad} failed`)
if (bad) process.exit(1)

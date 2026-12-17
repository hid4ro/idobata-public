// v16.38 (オーナー #1943): a wait without a post of its own (a thread waiting for the owner, an assignment proposal)
// opened only the thread's status panel, so pressing it from the 「待っている人」 band or the chip did not reach
// anything. Now /api/waits gives such rows a `jump` post (the newest status/ask record, or the newest assign
// record) and the page lands on that post. ref.post_id stays null, so seen/later/settle work as before.
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  const db = app.db
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString().replace(/\.\d+Z$/, 'Z')
  db.exec(`INSERT INTO threads(id,title,status,assignee,created_by,created_at,updated_at,resume_status) VALUES
    (10,'オーナー待ちの部屋','asking','m2','m1','${ago(1)}','${ago(0.5)}','doing'),
    (11,'古い答え待ち','asking','m3','m1','${ago(20)}','${ago(12)}','doing'),
    (12,'記録の無い部屋','asking','m2','m1','${ago(20)}','${ago(15)}','doing'),
    (14,'さっき待ちになった部屋','asking','m2','m1','${ago(2)}','${ago(1)}','doing')`)
  db.exec(`INSERT INTO threads(id,title,status,created_by,proposed_to,proposed_by,proposed_at,created_at,updated_at) VALUES
    (13,'提案の部屋','new','m1','m3','m1','${ago(0.2)}','${ago(1)}','${ago(0.2)}')`)
  const ins = db.prepare("INSERT INTO posts (author, author_key, body, thread_id, kind, created_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING id")
  // T10: an older status record, the one that made it wait, then 150 ordinary posts on top of it
  ins.get('てつだい役', 'm2', '状態を「作業中」にしたよ', 10, 'status', ago(0.9))
  const st = ins.get('てつだい役', 'm2', '状態を「オーナー待ち」にしたよ\nこの色でいい？', 10, 'status', ago(0.5)).id
  for (let i = 0; i < 150; i++) ins.get('てつだい役', 'm2', 'つづき ' + i, 10, null, ago(0.4))
  // T11: the wait came from an ask posted 12 days ago (older than the 7-day window, so no ask row any more)
  const oldAsk = ins.get('つなぎ役', 'm3', 'どっちにする？', 11, 'ask', ago(12)).id
  ins.get('つなぎ役', 'm3', 'ふつうの書き込み', 11, null, ago(11))
  // T12: nothing to point at
  ins.get('てつだい役', 'm2', 'ふつうの書き込み', 12, null, ago(15))
  // T13: the proposal record
  const prop = ins.get('ひとり', 'm1', 'つなぎ役を担当に提案したよ', 13, 'assign', ago(0.2)).id
  ins.get('ひとり', 'm1', 'よろしくね', 13, null, ago(0.1))

  await f.home()
  await page.waitForFunction(() => !loading && S.viewer && S.waits)

  // 1) the API
  const api1 = await page.evaluate(async () => (await fetch('/api/waits')).json())
  const row = (tid, kind) => (api1.waits || []).find((w) => w.place && w.place.thread_id === tid && w.kind === kind)
  check('T10 waits for the owner, jump is the newest status record', row(10, 'asking') && row(10, 'asking').jump === st && row(10, 'asking').ref.post_id === null)
  check('T11 (old ask, outside 7 days) jumps to that ask', row(11, 'asking') && row(11, 'asking').jump === oldAsk)
  check('T12 has no record, so no jump field', row(12, 'asking') && !('jump' in row(12, 'asking')))
  check('the proposal jumps to its assign record', row(13, 'proposal') && row(13, 'proposal').jump === prop)
  const own = api1.boardowner_waits || api1.owner_waits || []
  check('the owner chip list carries jump too', own.some((w) => w.place.thread_id === 10 && w.jump === st))
  check('a thread that started waiting inside the 7 days and has no record gets no jump', row(14, 'asking') && !('jump' in row(14, 'asking')))
  const looked = app.queries.filter((q) => /kind IN \('status','ask'\)|kind IN \('assign'\)/.test(q.sql)).map((q) => q.params[0])
  check('only the threads that started waiting before the 7 days are looked up (T11, T12)', JSON.stringify(looked.sort()) === '[11,12]')
  const q0 = app.queries.length
  await page.evaluate(async () => (await fetch('/api/waits')).json())
  await page.evaluate(async () => { await fetch('/api/posts', { method: 'POST', headers: { 'content-type': 'application/json', 'x-board-ui': '1' }, body: JSON.stringify({ body: 'ひとこと' }) }) })
  await page.evaluate(async () => (await fetch('/api/waits')).json())
  const lookups = app.queries.slice(q0).filter((q) => /kind IN \('status','ask'\)|kind IN \('assign'\)/.test(q.sql)).length
  const rebuilt = app.queries.slice(q0).some((q) => /SELECT id, title, status, assignee, created_by, proposed_to/.test(q.sql))
  check('the list was rebuilt after a new post', rebuilt)
  check('a rebuilt list does not read the old records again', lookups === 0)

  // 2) the band row in the room: lands on the status record (read back past the newest 100), no panel
  await page.evaluate(() => goTo('T10')); await page.waitForFunction(() => !loading && S.postsKey === 'T10')
  await page.waitForTimeout(300)
  check('the record is outside the first 100 posts', await page.evaluate((id) => !document.getElementById('m' + id), st))
  await page.click('#band-sum')
  const idx = await page.evaluate(() => bandWaits.findIndex((w) => w.kind === 'asking'))
  check('the band lists the owner wait', idx >= 0)
  const aria = await page.getAttribute('[data-wait="b' + idx + '"]', 'aria-label')
  check('its label says where it goes', !!aria && aria.includes('#' + st + ' へ'))
  await page.click('[data-wait="b' + idx + '"]')
  await page.waitForFunction((id) => !loading && !!document.getElementById('m' + id), st, { timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(400)
  const r2 = await page.evaluate((id) => {
    const el = document.getElementById('m' + id), fr = feed.getBoundingClientRect()
    if (!el) return null
    const b = el.getBoundingClientRect()
    return { visible: b.bottom > fr.top && b.top < fr.bottom, flash: el.classList.contains('flash') && el.classList.contains('long'), panel: !!S.tpanel }
  }, st)
  check('pressing it in the same room lands on the record', !!r2 && r2.visible)
  check('the record stands out', !!r2 && r2.flash)
  check('the status panel stays closed', !!r2 && !r2.panel)

  // 3) the chip from another room
  await page.evaluate(() => goTo('lobby')); await page.waitForFunction(() => !loading && S.postsKey === 'lobby')
  await page.evaluate((id) => { boardownerChipIdx = Math.max(0, boardownerWaits().findIndex((w) => w.jump === id)) }, st)
  const chipShown = await page.evaluate(() => !$('boardowner-chip').hidden)
  if (chipShown) await page.click('#boardowner-chip')
  else await page.evaluate(() => $('boardowner-chip').click())
  await page.waitForFunction((id) => !loading && S.postsKey === 'T10' && !!document.getElementById('m' + id), st, { timeout: 8000 }).catch(() => {})
  check('the chip opens the room on the record', await page.evaluate((id) => S.postsKey === 'T10' && !!document.getElementById('m' + id), st))

  // 4) no record at all: as before, the room opens with its status panel
  await page.evaluate(() => {
    const i = S.waits.findIndex((w) => w.place && w.place.thread_id === 12)
    shownWaits = S.waits; const b = document.createElement('button'); b.dataset.wait = String(i); document.body.appendChild(b); b.click(); b.remove()
  })
  await page.waitForFunction(() => !loading && S.postsKey === 'T12', null, { timeout: 8000 }).catch(() => {})
  check('a wait with nothing to point at still opens the panel', await page.evaluate(() => S.postsKey === 'T12' && !!S.tpanel))
  check('no page errors', f.errors.length === 0)
  await f.close()
} finally {
  await browser.close()
}
console.log(ok + ' ok, ' + bad + ' failed')
if (bad) process.exit(1)

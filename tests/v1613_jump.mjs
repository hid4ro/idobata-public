// v16.13 (#1313): a wait row (and the 「あなた待ち」 chip) jumps to its post. A thread loads only its newest
// 100 posts, so a post older than that could not be reached ("#N はこの画面には出てないよ"). Now the page reads
// back from that post first, keeps that range while you stay in the room, and makes the post stand out longer.
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  // an old ask to boardowner in T3, then 150 newer posts on top of it
  const ask = app.db.prepare("INSERT INTO posts (author, body, author_key, thread_id, kind) VALUES ('てつだい役', 'これでいい？', 'tetsudai', 3, 'ask') RETURNING id").get().id
  const ins = app.db.prepare("INSERT INTO posts (author, body, author_key, thread_id, reply_to_id) VALUES ('つなぎ役', ?, 'tsunagi', 3, NULL)")
  for (let i = 0; i < 150; i++) ins.run('つづき ' + i)
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer)

  // 1) from another room, through the wait list: opens T3 and lands on the old post
  const row = await page.evaluate((id) => {
    const i = (S.waits || []).findIndex((w) => w.ref && w.ref.post_id === id)
    return i
  }, ask)
  check('the old ask is in the waits list', row >= 0)
  await page.evaluate((id) => goTo('T3', { post: id, longFlash: true }), ask)
  await page.waitForFunction((id) => !loading && S.postsKey === 'T3' && !!document.getElementById('m' + id), ask, { timeout: 8000 }).catch(() => {})
  await page.waitForTimeout(400)
  const r1 = await page.evaluate((id) => {
    const el = document.getElementById('m' + id), fr = feed.getBoundingClientRect()
    if (!el) return null
    const b = el.getBoundingClientRect()
    return { flash: el.classList.contains('flash'), long: el.classList.contains('long'), visible: b.bottom > fr.top && b.top < fr.bottom,
      deep: S.deep && S.deep.from, toast: (document.querySelector('#toast') || {}).textContent || '' }
  }, ask)
  check('the old post is on screen after jumping', !!r1 && r1.visible)
  check('it stands out (flash, held longer)', !!r1 && r1.flash && r1.long)
  check('the room remembers how far back it read', !!r1 && r1.deep === ask)
  check('no "not on screen" notice', !!r1 && !/出てないよ/.test(r1.toast))

  // 2) a refresh in the same room keeps the old post
  await page.evaluate(() => load()); await page.waitForFunction(() => !loading); await page.waitForTimeout(200)
  check('reloading the room keeps the older range', await page.evaluate((id) => !!document.getElementById('m' + id), ask))
  check('the newest post is still there too', await page.evaluate(() => S.posts[S.posts.length - 1].body === 'つづき 149'))

  // 3) leaving the room drops the extra range
  await page.evaluate(() => goTo('lobby')); await page.waitForFunction(() => !loading && S.postsKey === 'lobby')
  check('another room starts from the newest posts again', await page.evaluate(() => S.deep === null))

  // 4) the wait row itself (data-wait) still works the same way
  await page.evaluate(() => goTo('T3')); await page.waitForFunction(() => !loading && S.postsKey === 'T3'); await page.waitForTimeout(300)
  check('a plain visit to T3 reads only the newest 100', await page.evaluate((id) => !document.getElementById('m' + id), ask))
  await page.evaluate((id) => jumpTo(id, true), ask)
  await page.waitForFunction((id) => !loading && !!document.getElementById('m' + id), ask, { timeout: 8000 }).catch(() => {})
  check('jumpTo inside the room reads back and lands', await page.evaluate((id) => !!document.getElementById('m' + id), ask))

  // 5) a post that is not in this room still gets the old notice, without looping
  await page.evaluate(() => jumpTo(1)); await page.waitForTimeout(1200)
  const r5 = await page.evaluate(() => ({ loading, toast: (document.querySelector('#toast') || {}).textContent || '' }))
  check('an id that is not in this room ends with the notice, without reloading forever', !r5.loading && /出てないよ/.test(r5.toast))
  check('no page errors', f.errors.length === 0)
  await f.close()
} finally {
  await browser.close()
}
console.log(ok + ' ok, ' + bad + ' failed')
if (bad) process.exit(1)

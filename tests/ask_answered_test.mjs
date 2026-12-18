// v15.1：選択肢を一度押したら「答えた」が見える（#955）
import { browserFixture, chromium } from './browser.mjs'
import assert from 'node:assert/strict'
const browser = await chromium.launch()
let ok = 0, fail = 0
const check = (c, m) => { if (c) ok++; else { fail++; console.log('FAIL', m) } }
for (const mobile of [true, false]) {
  const f = await browserFixture(browser, 'private', mobile)
  const { page, app } = f
  const tid = app.db.prepare("SELECT id FROM threads WHERE status IS NULL OR status <> 'closed' ORDER BY id LIMIT 1").get().id
  const r = await app.request('/api/posts', { method: 'POST', headers: { 'x-board-key': app.env.KEY_MIMAWARI, 'content-type': 'application/json' }, body: JSON.stringify({ body: '表示どう？', kind: 'ask', options: ['見えたよ', 'おかしい'], thread_id: tid }) })
  if (r.status !== 201) throw Error(r.status + ' ' + await r.text())
  const ask = (await r.json()).post.id
  await f.home()
  const open = async () => { await page.goto(`http://127.0.0.1:8959/?go=T${tid}&post=${ask}`); await page.waitForSelector(`#m${ask} .opt`) }
  await open()
  await page.waitForSelector(`#m${ask} .opt`)
  const g = `#m${ask} .opts-list`
  check(await page.locator(`${g} .opt[aria-pressed="true"]`).count() === 0, 'no pressed before')
  check(await page.locator(`${g} .opt-done`).count() === 0, 'no done before')
  let dialogs = []
  page.on('dialog', d => { dialogs.push(d.message()); d.accept() })
  let posts = 0
  page.on('request', q => { if (q.method() === 'POST' && q.url().endsWith('/api/posts')) posts++ })
  // 二連打しても1回しか送らない
  await page.locator(`${g} .opt`).first().click()
  await page.locator(`${g} .opt`).first().click({ force: true, timeout: 1500 }).catch(() => {})
  await page.waitForSelector(`${g} .opt-done`)
  await page.waitForTimeout(400)
  check(posts === 1, 'one post on double tap, got ' + posts)
  check(dialogs.length === 1 && dialogs[0] === '「見えたよ」で答える？', 'first confirm ' + JSON.stringify(dialogs))
  const pressed = await page.locator(`${g} .opt[aria-pressed="true"]`).allTextContents()
  check(pressed.length === 1 && pressed[0] === '見えたよ', 'pressed=' + JSON.stringify(pressed))
  { const dt = await page.locator(`${g} .opt-done`).innerText(); check(/答えたよ\s*#\d+/.test(dt), "done text " + JSON.stringify(dt)) }
  const st = await page.locator(`${g} .opt.on`).evaluate(e => { const s = getComputedStyle(e); return { bg: s.backgroundColor, h: e.getBoundingClientRect().height, svg: !!e.querySelector('svg') } })
  const off = await page.locator(`${g} .opt:not(.on):not(.opt-none)`).evaluate(e => getComputedStyle(e).backgroundColor)
  check(st.bg !== off && st.svg && st.h >= 44, 'on style ' + JSON.stringify(st) + ' off ' + off)
  const dh = await page.locator(`${g} .opt-done`).evaluate(e => e.getBoundingClientRect().height)
  check(dh >= 44, 'done 44px ' + dh)
  // 同じのをもう一度：送らずに知らせるだけ
  dialogs = []
  await page.locator(`${g} .opt.on`).click()
  await page.waitForTimeout(500)
  check(posts === 1 && dialogs.length === 0, 'same again: no post/no confirm')
  check(/もう #\d+ で「見えたよ」って答えてるよ/.test(await page.locator('#toast, .toast').first().innerText().catch(() => '')), 'toast same')
  // 違うのを押すと答え直しの確認
  page.removeAllListeners('dialog')
  page.on('dialog', d => { dialogs.push(d.message()); d.dismiss() })
  await page.locator(`${g} .opt:not(.on):not(.opt-none)`).click()
  await page.waitForTimeout(400)
  check(dialogs.length === 1 && /答え直す？$/.test(dialogs[0]) && dialogs[0].includes('「見えたよ」って答えてるよ'), 'redo confirm ' + JSON.stringify(dialogs))
  check(posts === 1, 'dismiss sends nothing')
  // 読み直しても答えた形が残る
  await open(); await page.waitForSelector(`${g} .opt-done`)
  check((await page.locator(`${g} .opt[aria-pressed="true"]`).allTextContents()).join() === '見えたよ', 'after reload')
  // 押したことが返事の #id へ移れる
  await page.locator(`${g} .opt-done`).click()
  await page.waitForTimeout(600)
  check(f.errors.length === 0, 'errors ' + JSON.stringify(f.errors))
  await page.screenshot({ path: `.local/tests/t151/ask-${mobile ? 'm' : 'd'}.png` })
  await f.close()
}
await browser.close()
console.log(`${ok} ok / ${fail} fail`)
process.exit(fail ? 1 : 0)

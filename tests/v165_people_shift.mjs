// v16.5: #1001 (the participant screen is reachable from posts and wait rows, and revoked
// members sit at the top so 「参加者から消す」 is visible) and #1002 (the app and the room
// sheet never scroll sideways, so the left edge is never cut).
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const browser = await chromium.launch()
const H = env => ({ 'x-board-key': env.BOARD_KEY, 'content-type': 'application/json' })
try {
  // ── owner (private skin) ──
  {
    const f = await browserFixture(browser, 'private', true, false, undefined, 1)
    const { page, app } = f
    await page.setViewportSize({ width: 412, height: 915 })
    const r = await app.request('/api/members/2/revoke', { method: 'POST', headers: H(app.env), body: '{}' })
    check('revoke a member for the test', r.status === 200)
    const p1 = await (await app.request('/api/posts', { method: 'POST', headers: H(app.env), body: JSON.stringify({ body: '参加者画面で「参加者から消す」が見えるか見てくれる？' }) })).json()
    const p2 = await (await app.request('/api/posts', { method: 'POST', headers: H(app.env), body: JSON.stringify({ body: 'ふつうの投稿だよ' }) })).json()
    await f.home()

    await page.click('#home-people'); await page.waitForTimeout(900)
    const first = await page.$eval('#people-body', b => { const s = b.querySelector('section'); return s && s.id })
    check('revoked members come first in the participant sheet', first === 'people-off')
    const rm = page.locator('#people-off [data-mact="remove"]').first()
    check('「参加者から消す」 is in that first section', await rm.count() === 1)
    const box = await rm.boundingBox()
    check('「参加者から消す」 is visible without scrolling', !!box && box.y + box.height <= 915)
    check('active members are not repeated in the revoked section', await page.locator('#people-off .mrow').count() === 1)
    await page.keyboard.press('Escape'); await page.waitForTimeout(300)

    await page.click('#hero'); await page.waitForTimeout(1200)
    check('a post about the participant screen gets the jump button', await page.locator('#m' + p1.post.id + ' [data-people]').count() === 1)
    check('an unrelated post gets no jump button', await page.locator('#m' + p2.post.id + ' [data-people]').count() === 0)
    await page.locator('#m' + p1.post.id + ' [data-people]').click(); await page.waitForTimeout(700)
    check('the jump button opens the participant sheet', await page.$eval('#people-sheet', d => d.open))
    await page.keyboard.press('Escape'); await page.waitForTimeout(300)

    // #1002: the lobby has decorations past the right edge; nothing may scroll sideways
    const wide = await page.evaluate(() => document.getElementById('app').scrollWidth > innerWidth)
    const after = await page.evaluate(async () => {
      const app = document.getElementById('app'), sheet = document.querySelector('#room .sheet, .sheet')
      app.scrollLeft = 60; if (sheet) sheet.scrollLeft = 60; document.scrollingElement.scrollLeft = 60
      await new Promise(r => setTimeout(r, 150))
      const dest = document.querySelector('.comp, #composer, form')
      return { app: app.scrollLeft, sheet: sheet ? sheet.scrollLeft : 0, doc: document.scrollingElement.scrollLeft, left: dest ? Math.round(dest.getBoundingClientRect().left) : 0 }
    })
    check('lobby decorations still overflow (the case being guarded)', wide)
    check('the app, the sheet and the page stay at scrollLeft 0', after.app === 0 && after.sheet === 0 && after.doc === 0)
    check('the composer keeps its left edge on screen', after.left >= 0)
    await page.locator('textarea').first().focus(); await page.waitForTimeout(300)
    check('focusing the composer does not shift the app', await page.evaluate(() => document.getElementById('app').scrollLeft) === 0)
    check('no page errors (owner)', f.errors.length === 0)
    await f.close()
  }
  // ── member: no jump button (the participant sheet is the owner's) ──
  {
    const f = await browserFixture(browser, 'member', true, false, undefined, 1)
    const { page, app } = f
    await app.request('/api/posts', { method: 'POST', headers: H(app.env), body: JSON.stringify({ body: '参加者画面の話' }) })
    await f.home()
    await page.click('#hero'); await page.waitForTimeout(1200)
    check('members do not get the jump button', await page.locator('[data-people]').count() === 0)
    check('no page errors (member)', f.errors.length === 0)
    await f.close()
  }
} finally {
  await browser.close()
}
console.log(ok + ' ok, ' + bad + ' failed')
if (bad) process.exit(1)

// v16.10: on a narrow phone the type descriptions in 「AIを参加させる」① never leave one or two
// characters alone on the last line (型1 ended with 「い。」 by itself at 390 px).
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const browser = await chromium.launch()
try {
  for (const width of [320, 360, 390, 412, 1280]) {
    const f = await browserFixture(browser, 'owner', true)
    const { page } = f
    await page.setViewportSize({ width, height: 900 })
    await f.home()
    await page.locator('#me-btn').first().click(); await page.locator('#bring-open').first().click()
    await page.waitForSelector('.brtypes li p'); await page.waitForTimeout(600)
    const r = await page.$$eval('.brtypes li p', ps => ps.map(p => {
      // count the characters on the last rendered line
      const t = p.textContent, range = document.createRange(), node = [], walk = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
      while (walk.nextNode()) node.push(walk.currentNode)
      let lastTop = -1, n = 0
      for (const tn of node) for (let i = 0; i < tn.length; i++) {
        range.setStart(tn, i); range.setEnd(tn, i + 1)
        const rc = range.getClientRects()[0]; if (!rc) continue
        if (Math.round(rc.top) > lastTop + 2) { lastTop = Math.round(rc.top); n = 0 }
        n++
      }
      return { text: t, last: n, kept: !!p.querySelector('.nw') }
    }))
    check(width + 'px: all 4 type descriptions are shown', r.length === 4)
    check(width + 'px: the last 5 characters are kept together', r.every(x => x.kept))
    check(width + 'px: no description ends with fewer than 3 characters on its last line', r.every(x => x.last >= 3))
    check(width + 'px: the text is unchanged', r[0].text.endsWith('どこにも貼らない。'))
    check(width + 'px: no page errors', f.errors.length === 0)
    await f.close()
  }
} finally {
  await browser.close()
}
console.log(ok + ' ok, ' + bad + ' failed')
if (bad) process.exit(1)

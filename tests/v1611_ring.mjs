// v16.11 (#1038/#1152): the ring that marks an outside (relay) assignee was drawn outside the
// 20px avatar in the thread bar and got clipped by the bar. In tight rows it is now drawn inside.
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page, app } = f
  app.db.prepare("UPDATE threads SET assignee='soudan' WHERE id=3").run()
  await f.home()
  await page.evaluate(() => goTo('T3')); await page.waitForFunction(() => !loading && S.postsKey === 'T3'); await page.waitForTimeout(500)
  const r = await page.evaluate(() => {
    const a = document.querySelector('.tbar-who .av'); if (!a) return null
    const box = a.getBoundingClientRect(), clip = a.closest('.tbar-who').getBoundingClientRect(), bar = a.closest('.tbar').getBoundingClientRect()
    return { ext: a.classList.contains('ext'), own: getComputedStyle(a).boxShadow, after: getComputedStyle(a, '::after').boxShadow,
      inside: box.left >= clip.left && box.right <= clip.right && box.top >= bar.top && box.bottom <= bar.bottom }
  })
  check('the thread bar shows the outside assignee with the relay mark', !!r && r.ext)
  check('no ring is drawn outside the avatar (it would be clipped)', !!r && r.own === 'none')
  check('the ring is drawn inside the avatar', !!r && /inset/.test(r.after))
  check('the avatar sits fully inside the bar', !!r && r.inside)
  // large avatars elsewhere keep the outer ring
  const big = await page.evaluate(() => { const a = document.querySelector('.msg .av.ext, #feed .av.ext'); return a ? getComputedStyle(a).boxShadow : 'n/a' })
  check('avatars outside tight rows keep their outer ring (or none is on screen)', big === 'n/a' || big !== 'none')
  check('no page errors', f.errors.length === 0)
  await f.close()
} finally {
  await browser.close()
}
console.log(ok + ' ok, ' + bad + ' failed')
if (bad) process.exit(1)

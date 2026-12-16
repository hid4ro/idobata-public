// v16.23 (aruji, chat 2026-12-16 "縁側のつなぎ役耳切れちゃってる？"): the tips of tsunagi's ears were cut flat at the top
// of her figure. The figure now has 14px more on top with pointed tips (assets/meta.json padTop). The body keeps its size:
// the extra height only reaches upward (figs.tsunagi.tall), on the veranda, in the chat crest and while loading.
import { browserFixture, chromium } from './browser.mjs'
import { readFileSync } from 'node:fs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const meta = JSON.parse(readFileSync(new URL('../build/assets/meta.json', import.meta.url)))
check('meta: tsunagi is 366x414 with padTop 14', meta.tsunagi.w === 366 && meta.tsunagi.h === 414 && meta.tsunagi.padTop === 14)
check('meta: the other figures have no padTop', ['tetsudai', 'mimawari', 'soudan', 'codex'].every(k => !meta[k].padTop))
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true, true, undefined, 1)
  const { page } = f
  await f.home(); await page.waitForFunction(() => !loading && S.viewer)
  const r = await page.evaluate(() => {
    const fm = ST.figs.tsunagi, i = document.querySelector('#hero-figs img.fig[data-fig="tsunagi"]'), w = i.closest('.fw')
    const s = ST.slots.find(x => x.id === i.dataset.slot), hb = ST.persp.home.h * depth('home', s.y)
    const box = w.getBoundingClientRect(), u = box.height / parseFloat(getComputedStyle(w).height)
    return { tall: fm.tall, h: fm.h, others: ['tetsudai', 'mimawari', 'soudan', 'codex'].map(k => ST.figs[k].tall), natural: [i.naturalWidth, i.naturalHeight],
      ratio: parseFloat(w.style.height.replace(/[^0-9.]/g, '')) / (hb * s.scale), wpx: parseFloat(w.style.width.replace(/[^0-9.]/g, '')), body: hb * s.scale * 366 / 400 }
  })
  check('CFG: figs.tsunagi.tall = 414/400, the others none', Math.abs(r.tall - 414 / 400) < 1e-3 && r.others.every(t => t === undefined))
  check('the new figure is served (366x414)', r.natural[0] === 366 && r.natural[1] === 414)
  check('veranda: the figure is taller by the added top only', Math.abs(r.ratio - 414 / 400) < 0.01)
  check('veranda: the body keeps its width', Math.abs(r.wpx - r.body) < 0.05)
  const ld = await page.evaluate(() => {
    S.postsKey = null; renderFeed({})
    const i = [...document.querySelectorAll('#feedin .ld-fig')].find(x => /fig-tsunagi/.test(x.src))
    return i && [parseFloat(i.style.width), parseFloat(i.style.height)]
  })
  check('loading: tsunagi keeps the same body width (54px tall body)', ld && Math.abs(ld[1] - 54 * 414 / 400) < 0.2 && Math.abs(ld[0] - 54 * 366 / 400) < 0.2)
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
  await f.close?.()
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)

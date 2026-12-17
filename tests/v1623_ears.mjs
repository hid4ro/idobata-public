// v16.23 (boardowner, chat 2026-12-16 "縁側のつなぎ役耳切れちゃってる？"): the tips of tsunagi's ears were cut flat at the top
// of her figure. The figure now has 14px more on top with pointed tips (assets/meta.json padTop). The body keeps its size:
// the extra height only reaches upward (figs.tsunagi.tall), on the veranda, in the chat crest and while loading.
// v16.24.1 (v16.23.2 in production): the figure was cropped again from boardowner's original picture (440x715). The size is set
// in meta.json (tall 1.12) and she sits 8px lower on the veranda (figs.tsunagi.drop) so the cushion still meets her.
import { browserFixture, chromium } from './browser.mjs'
import { readFileSync } from 'node:fs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const meta = JSON.parse(readFileSync(new URL('../build/assets/meta.json', import.meta.url)))
check('meta: tsunagi is 440x715 with tall 1.12 and drop 8', meta.tsunagi.w === 440 && meta.tsunagi.h === 715 && meta.tsunagi.tall === 1.12 && meta.tsunagi.drop === 8)
check('meta: the other figures have no padTop/tall/drop', ['tetsudai', 'mimawari', 'soudan', 'codex'].every(k => !meta[k].padTop && !meta[k].tall && !meta[k].drop))
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true, true, undefined, 1)
  const { page } = f
  await f.home(); await page.waitForFunction(() => !loading && S.viewer)
  const r = await page.evaluate(() => {
    const fm = ST.figs.tsunagi, i = document.querySelector('#hero-figs img.fig[data-fig="tsunagi"]'), w = i.closest('.fw')
    const s = ST.slots.find(x => x.id === i.dataset.slot), hb = ST.persp.home.h * depth('home', s.y)
    const box = w.getBoundingClientRect(), u = box.height / parseFloat(getComputedStyle(w).height)
    return { tall: fm.tall, drop: fm.drop, h: fm.h, top: parseFloat(w.style.top.replace(/[^0-9.-]/g, '')), fh: parseFloat(w.style.height.replace(/[^0-9.]/g, '')), sy: s.y, others: ['tetsudai', 'mimawari', 'soudan', 'codex'].map(k => [ST.figs[k].tall, ST.figs[k].drop]), natural: [i.naturalWidth, i.naturalHeight],
      ratio: parseFloat(w.style.height.replace(/[^0-9.]/g, '')) / (hb * s.scale), wpx: parseFloat(w.style.width.replace(/[^0-9.]/g, '')), body: hb * s.scale * 1.12 * 440 / 715 }
  })
  check('CFG: figs.tsunagi.tall = 1.12 and drop = 8, the others none', r.tall === 1.12 && r.drop === 8 && r.others.every(t => t[0] === undefined && t[1] === undefined))
  check('the new figure is served (440x715)', r.natural[0] === 440 && r.natural[1] === 715)
  check('veranda: the figure is 1.12 times the seat height', Math.abs(r.ratio - 1.12) < 0.01)
  check('veranda: the width follows the picture', Math.abs(r.wpx - r.body) < 0.05)
  check('veranda: she sits 8px lower', Math.abs(r.top - (r.sy - r.fh + 8)) < 0.05)
  const ld = await page.evaluate(() => {
    S.postsKey = null; renderFeed({})
    const i = [...document.querySelectorAll('#feedin .ld-fig')].find(x => /fig-tsunagi/.test(x.src))
    return i && [parseFloat(i.style.width), parseFloat(i.style.height)]
  })
  check('loading: tsunagi is 54px x 1.12 tall with the picture width', ld && Math.abs(ld[1] - 54 * 1.12) < 0.2 && Math.abs(ld[0] - 54 * 1.12 * 440 / 715) < 0.2)
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
  await f.close?.()
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)

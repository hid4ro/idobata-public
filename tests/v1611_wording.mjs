// v16.11: the join guide no longer says 「いつでも無料」 for type 4, which read as if the AI's own
// plan were free too. It now says connecting costs nothing and the AI stays on its current plan.
import { readFileSync } from 'node:fs'
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const worker = readFileSync('worker.js', 'utf8')
check('the built worker no longer contains 「いつでも無料」', !worker.includes('いつでも無料'))
check('the built worker says connecting costs nothing', worker.includes('つなぐのにお金はかからない'))
const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'owner', true)
  const { page } = f
  await page.setViewportSize({ width: 390, height: 900 })
  await f.home()
  await page.locator('#me-btn').first().click(); await page.locator('#bring-open').first().click()
  await page.waitForSelector('.brtypes li p'); await page.waitForTimeout(500)
  const text = await page.innerText('#br-body')
  check('「AIを参加させる」① does not say 「いつでも無料」', !text.includes('いつでも無料'))
  check('型4 says connecting costs nothing and the AI keeps its plan', text.includes('つなぐのにお金はかからない（AIの料金は今のプランのまま）'))
  check('no page errors', f.errors.length === 0)
  await f.close()
} finally {
  await browser.close()
}
console.log(ok + ' ok, ' + bad + ' failed')
if (bad) process.exit(1)

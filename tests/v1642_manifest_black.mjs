// v16.42（オーナー）：ホーム画面に入れた時の下の帯（ジェスチャーの帯）は、入れた時に読んだ manifest の色で塗られ、ページからは変えられない。
// だから manifest の theme_color・background_color を黒に固定する（スプラッシュの地も黒）。上の帯は今までどおり、ページの theme-color が時間帯の空の色を追う。
import { demo } from './local.mjs'
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (m, c) => { if (c) { ok++; console.log('  ok  ', m) } else { bad++; console.log('  FAIL', m) } }

{
  const { request, close } = await demo()
  try {
    const r = await request('/manifest.webmanifest')
    const m = await r.json()
    check('the manifest is served to anyone', r.status === 200 && /manifest\+json/.test(r.headers.get('content-type') || ''))
    check('theme_color is black', m.theme_color === '#000000')
    check('background_color is the same black', m.background_color === '#000000')
    check('the rest is as before', m.display === 'standalone' && m.start_url === '/' && m.icons.length === 3)
  } finally { await close() }
}

const browser = await chromium.launch()
try {
  const f = await browserFixture(browser, 'private', true)
  const { page } = f
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer)
  const bars = { morning: '#d0e8e1', day: '#fbf6ea', evening: '#f29a63', night: '#0f1438' }
  const got = await page.evaluate(() => ({ time: document.documentElement.dataset.time || document.body.dataset.time, tc: document.querySelector('meta[name="theme-color"]').content, link: !!document.querySelector('link[rel="manifest"]') }))
  check('the page still links the manifest', got.link)
  check('the top bar still follows the sky (' + got.time + ' → ' + got.tc + ')', Object.values(bars).includes(got.tc) && got.tc !== '#000000')
  if (f.errors.length) console.log(f.errors)
  check('no page errors', !f.errors.length)
} finally { await browser.close() }

console.log(`v16.42 manifest black: ${ok} ok, ${bad} failed`)
if (bad) process.exit(1)

// v16.21 (boardowner #1452): the device back button walks back through the board's own screens instead of leaving
// (to the login page). Sheets close on back. Logging in from the login page replaces it, so back never returns there.
// History holds only screen names; the URL stays "/".
import { browserFixture, chromium } from './browser.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }

const browser = await chromium.launch()
try {
  // 1. login from the login page
  const a = await browserFixture(browser, 'anon', true)
  await a.home()
  await a.page.waitForSelector('#login:not([hidden])')
  const len0 = await a.page.evaluate(() => history.length)
  await a.page.fill('#login-name', 'オーナー'); await a.page.fill('#key', 'まちがいの合言葉')
  await a.page.click('#key-form button[type=submit]')
  await a.page.waitForFunction(() => document.getElementById('key-err').textContent.length > 0)
  check('a wrong passphrase shows the message without leaving the page', await a.page.evaluate(() => location.search === '' && document.getElementById('key-err').textContent.includes('違う')))
  check('and the button is usable again', await a.page.evaluate(() => !document.querySelector('#key-form button[type=submit]').disabled))
  await a.page.fill('#key', a.app.env.BOARD_KEY)
  await Promise.all([a.page.waitForNavigation(), a.page.click('#key-form button[type=submit]')])
  await a.page.waitForFunction(() => window.S && S.viewer && !loading)
  check('the right passphrase opens the board', await a.page.evaluate(() => S.viewer === 'boardowner'))
  check('the login page was replaced (history did not grow)', await a.page.evaluate((n) => history.length === n, len0))
  check('the passphrase is not in the URL or the history state', await a.page.evaluate((k) => !location.href.includes(k) && !JSON.stringify(history.state).includes(k) && location.pathname === '/' && !location.search, a.app.env.BOARD_KEY))
  // (the anon fixture blocks the private art that the board loads after login; anything else is an error)
  const realErr = a.errors.filter((e) => !/^Blocked request: \/art\//.test(e))
  check('no page errors on the login path', realErr.length === 0 || (console.log(realErr), false))

  // 2. screens
  const f = await browserFixture(browser, 'private', true)
  const { page } = f
  await f.home()
  await page.waitForFunction(() => !loading && S.viewer)
  const st = () => page.evaluate(() => ({ v: S.view, s: history.state, n: history.length, open: [...document.querySelectorAll('dialog[open]')].map((d) => d.id) }))
  const back = async () => { await page.goBack({ waitUntil: 'commit' }).catch(() => {}); await page.waitForTimeout(250); await page.waitForFunction(() => !window.loading).catch(() => {}) }
  const s0 = await st()
  check('the first screen is in the history', s0.s && s0.s.idb === 1 && s0.s.v === 'home' && s0.s.n === 0)
  await page.evaluate(() => goTo('threads', {})); await page.waitForTimeout(100)
  await page.evaluate(() => goTo('T1', {})); await page.waitForFunction(() => !loading)
  check('home → threads → T1 stacks two entries', (await st()).n === s0.n + 2)
  await back()
  check('back from a thread goes to the thread list', (await st()).v === 'threads')
  await back()
  check('back again goes to the veranda', (await st()).v === 'home')
  await page.evaluate(() => goTo('T1', {})); await page.waitForFunction(() => !loading)
  await page.click('#back'); await page.waitForTimeout(300)
  const u1 = await st()
  check('the in-app 「スレッド一覧」 from a thread opened at home replaces it with the list', u1.v === 'threads' && u1.s.n === 1 && u1.s.p === 'home')
  await back()
  check('so back from that list goes home, not into the thread again', (await st()).v === 'home')
  await page.evaluate(() => goTo('threads', {})); await page.waitForTimeout(100)
  await page.evaluate(() => goTo('T1', {})); await page.waitForFunction(() => !loading)
  await page.click('#back'); await page.waitForTimeout(300)
  check('the in-app back to the list walks history back (no new entry)', (await st()).v === 'threads' && (await st()).s.n === 1)
  await page.evaluate(() => goTo('lobby', {})); await page.waitForTimeout(100)
  check('switching list → lobby replaces, not stacks', (await st()).s.n === 1 && (await st()).v === 'lobby')
  await back()
  check('so back from the lobby goes to the veranda', (await st()).v === 'home')

  // 3. sheets
  await page.evaluate(() => goTo('T1', {})); await page.waitForFunction(() => !loading)
  await page.evaluate(() => $('me-btn').click()); await page.waitForSelector('#menu-sheet[open]')
  check('opening the menu sheet stacks an entry for it', (await st()).s.dlg === 'menu-sheet')
  await back()
  const s3 = await st()
  check('back closes the sheet and stays in the thread', s3.open.length === 0 && s3.v === 'T1')
  await back()
  check('the next back leaves the thread', (await st()).v === 'home')
  await page.evaluate(() => goTo('T1', {})); await page.waitForFunction(() => !loading)
  await page.evaluate(() => $('me-btn').click()); await page.waitForSelector('#menu-sheet[open]')
  await page.evaluate(() => $('menu-sheet').close()); await page.waitForTimeout(100)   // the close event comes a moment later
  check('closing the sheet by hand leaves a spare entry', (await st()).s.dup === true)
  await back()
  check('one back after that still leaves the thread (the spare is skipped)', (await st()).v === 'home')
  check('the URL never changed', await page.evaluate(() => location.pathname === '/' && !location.search && !location.hash))
  check('no page errors', f.errors.length === 0 || (console.log(f.errors), false))
} finally { await browser.close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)

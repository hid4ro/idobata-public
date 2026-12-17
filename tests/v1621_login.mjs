// v16.21: the login page's own script logs in with x-board-login: json and gets JSON (201 with the session cookie, 401 wrong,
// 429 locked), so it can replace the login page instead of leaving it in the history. A plain form post still gets the
// same 303 redirects as before. The passphrase never appears in a URL.
import { demo } from './local.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const { env, request, close } = await demo()
try {
  const post = (password, ui) => request('/login', { method: 'POST', headers: { ...(ui ? { 'x-board-login': 'json' } : {}), 'sec-fetch-site': 'same-origin' }, body: new URLSearchParams({ username: 'オーナー', password }), redirect: 'manual' })
  const plainOk = await post(env.BOARD_KEY, false)
  check('form post: right passphrase → 303 / with the cookie', plainOk.status === 303 && plainOk.headers.get('location') === '/' && /HttpOnly/i.test(plainOk.headers.get('set-cookie') || ''))
  const plainBad = await post('まちがい', false)
  check('form post: wrong passphrase → 303 /?login=failed', plainBad.status === 303 && plainBad.headers.get('location') === '/?login=failed' && !plainBad.headers.get('set-cookie'))
  const uiOk = await post(env.BOARD_KEY, true)
  check('page script: right passphrase → 201 JSON with the same cookie', uiOk.status === 201 && (await uiOk.json()).ok === true && /HttpOnly/i.test(uiOk.headers.get('set-cookie') || '') && !uiOk.headers.get('location'))
  const sess = uiOk.headers.get('set-cookie').split(';')[0]
  check('that session opens the board', (await request('/api/threads', { headers: { cookie: sess } })).status === 200)
  const uiBad = await post('まちがい', true)
  check('page script: wrong passphrase → 401 JSON, no cookie', uiBad.status === 401 && (await uiBad.json()).error === 'failed' && !uiBad.headers.get('set-cookie'))
  for (let i = 0; i < 10; i++) await post('まちがい' + i, true)
  const uiLocked = await post(env.BOARD_KEY, true)
  check('page script: locked → 429 JSON', uiLocked.status === 429 && (await uiLocked.json()).error === 'locked')
  const plainLocked = await post(env.BOARD_KEY, false)
  check('form post: locked → 303 /?login=locked', plainLocked.status === 303 && plainLocked.headers.get('location') === '/?login=locked')
  const cross = await request('/login', { method: 'POST', headers: { 'x-board-login': 'json', 'sec-fetch-site': 'cross-site' }, body: new URLSearchParams({ password: env.BOARD_KEY }) })
  check('a cross-site post is still refused even with the header', cross.status === 403)
} finally { close() }
console.log(`${ok} ok / ${bad} fail`)
process.exit(bad ? 1 : 0)

// v16.29 (check of v16.28), changed in v16.31: the latest number never leaks between boards.
// v16.31: only board 1 keeps the marker in KV (sys:latest-marker, written by the scheduled job every 2 minutes).
// Board 2 and later answer from D1 with the 12 s cache as before v16.28, and never write a KV marker.
import { setup } from './boards-fixture.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const f = await setup()
const { api, call, env, db, kv } = f
try {
  const latest = async (h) => (await (await call('/api/latest', h)).json())
  const h1 = { 'x-board-key': env.BOARD_KEY }
  const h2 = await f.ownerFor('LatestBoardTwo')
  const p1 = (await api('/api/posts', h1, { body: 'BoardOneLatest' })).post.id
  const board2 = db.prepare("SELECT id FROM boards WHERE owner_kind = 'account' ORDER BY id DESC LIMIT 1").get().id
  const one = await latest(h1)
  check('board 1 sees its own latest #' + p1, one.latest_id === p1)
  const two = await latest(h2)
  check('board 2 (no posts yet) does not see board 1\'s number', two.latest_id !== p1 && !two.latest_id)
  const p2 = (await api('/api/posts', h2, { body: 'BoardTwoLatest' })).post.id
  const two2 = await latest(h2)
  check('board 2 sees its own latest #' + p2 + ' right after posting', two2.latest_id === p2)
  const p1b = (await api('/api/posts', h1, { body: 'BoardOneAgain' })).post.id
  check('board 1 sees #' + p1b + ' and board 2 still sees #' + p2, (await latest(h1)).latest_id === p1b && (await latest(h2)).latest_id === p2)
  await f.cron()
  const all = [...kv.keys()].filter(k => k.includes('latest-marker'))
  check('after the cron, the only KV marker is board 1\'s sys:latest-marker (board ' + board2 + ' has none)', all.length === 1 && all[0] === 'sys:latest-marker')
  check('board 1\'s key holds #' + p1b, JSON.parse(kv.get('sys:latest-marker')).latest_id === p1b)
  check('the anonymous latest is board 1', (await latest({})).latest_id === p1b)
} finally { f.close?.() }
console.log(`v1629_latest_boards: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)

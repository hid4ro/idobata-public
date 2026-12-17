// v16.29 (check of v16.28): the latest marker in KV (sys:latest-marker) is kept per board. FILES is already wrapped per board
// (boards.js: every key of board N > 1 gets "b<N>:" in front), so board 1 uses sys:latest-marker and board N uses b<N>:sys:latest-marker.
// Another board's screen must never see board 1's latest post number.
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
  check('board 2 sees its own latest #' + p2, two2.latest_id === p2)
  const p1b = (await api('/api/posts', h1, { body: 'BoardOneAgain' })).post.id
  check('board 1 sees #' + p1b + ' and board 2 still sees #' + p2, (await latest(h1)).latest_id === p1b && (await latest(h2)).latest_id === p2)
  const keys = [...kv.keys()].filter(k => k.startsWith('sys:latest-marker'))
  const k2 = 'b' + board2 + ':sys:latest-marker'
  const all = [...kv.keys()].filter(k => k.includes('latest-marker'))
  check('KV keys: board 1 uses sys:latest-marker, board ' + board2 + ' uses ' + k2, all.length === 2 && keys.length === 1 && all.includes(k2))
  // KV writes to one key are spaced 1.1 s apart (v16.28), so a key may still hold an older number of its own board until the next flush.
  // What must hold: a board's key never holds another board's number.
  const v1 = JSON.parse(kv.get('sys:latest-marker')).latest_id, v2 = JSON.parse(kv.get(k2)).latest_id
  check('board 1\'s key holds a board 1 number (now #' + v1 + '), board ' + board2 + '\'s key holds a board ' + board2 + ' number (now #' + v2 + ')', [p1, p1b].includes(v1) && [0, p2].includes(v2))
  check('the anonymous latest is board 1', (await latest({})).latest_id === p1b)
} finally { f.close?.() }
console.log(`v1629_latest_boards: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)

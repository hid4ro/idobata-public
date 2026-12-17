// v16.28 (relay review): the 7-day post memo behind the waits belongs to one board. Warm board 1 on a worker, then read board 2's
// waits on the same worker: they must be exactly what a cold worker gives for board 2, and nothing of board 1 may appear.
import { setup } from './boards-fixture.mjs'
import { fixture } from './local.mjs'
import { randomBytes } from 'node:crypto'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const f = await setup()
const { api, call, env, db } = f
try {
  const waits = async (h, c = call) => { const r = await c('/api/waits', h); const j = await r.json(); delete j.viewer; return j }
  const coldCall = () => {
    const cold = fixture(db, { pass: randomBytes(12).toString('hex') })
    Object.assign(cold.env, { ...env, DB: cold.env.DB })   // same secrets, its own fresh worker (cold memo)
    return (path, headers = {}) => cold.request(path, { headers: { ...headers } })
  }
  const h1 = { 'x-board-key': env.BOARD_KEY }
  const h2 = await f.ownerFor('WaitsBoardTwo')
  // board 2: a member and a post addressed to it, so board 2 has a wait of its own
  const m2 = (await api('/api/members', h2, { name: 'WaitsTwoBot', family: true })).member
  const p2 = (await api('/api/posts', h2, { body: 'BoardTwoOnly', addressed_to: m2.key_id })).post.id
  // board 1: a wait too
  const p1 = (await api('/api/posts', h1, { body: 'BoardOneOnly', addressed_to: 'つなぎ役' })).post.id

  const one = await waits(h1)   // warms board 1's memo on this worker
  check('board 1 has its own wait #' + p1, Object.keys(one.waits_by_post || {}).includes(String(p1)))
  const two = await waits(h2)   // same worker, board 2
  const twoCold = await waits(h2, coldCall())
  check('board 2 on the warm worker = board 2 on a cold worker', JSON.stringify(two) === JSON.stringify(twoCold))
  check('board 2 has its own wait #' + p2, Object.keys(two.waits_by_post || {}).includes(String(p2)))
  const board2Ids = new Set(db.prepare('SELECT id FROM posts WHERE board_id = (SELECT board_id FROM posts WHERE id = ?)').all(p2).map(r => String(r.id)))
  check('board 2 shows no post of another board', Object.keys(two.waits_by_post || {}).every(id => board2Ids.has(id)) && !JSON.stringify(two).includes('BoardOneOnly'))

  // more posts on both boards, read alternately on the same worker (both memos are now warm)
  const p1b = (await api('/api/posts', h1, { body: 'BoardOneAgain', addressed_to: 'つなぎ役' })).post.id
  const p2b = (await api('/api/posts', h2, { body: 'BoardTwoAgain', addressed_to: m2.key_id })).post.id
  const one2 = await waits(h1), two2 = await waits(h2)
  check('after more posts: board 1 warm = cold', JSON.stringify(one2) === JSON.stringify(await waits(h1, coldCall())))
  check('after more posts: board 2 warm = cold', JSON.stringify(two2) === JSON.stringify(await waits(h2, coldCall())))
  check('each board sees only its own new post', Object.keys(one2.waits_by_post).includes(String(p1b)) && !Object.keys(one2.waits_by_post).includes(String(p2b)) &&
    Object.keys(two2.waits_by_post).includes(String(p2b)) && !Object.keys(two2.waits_by_post).includes(String(p1b)))
} finally { f.close?.() }
console.log(`v1628_waits_boards: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)

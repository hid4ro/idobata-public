// v16.33 (boardowner, after v16.32 dropped the T numbers: "同じスレがあるときは見えないSQLでなんとかしてよ"):
// when a board already has a thread with the same title, the server gives the new (or renamed) one 「（2）」「（3）」…
// so that the pickers can always tell them apart. Other boards don't count. The title stays within 80 characters.
import { setup } from './boards-fixture.mjs'

let ok = 0, bad = 0
const check = (label, cond) => { console.log(cond ? '  ok  ' : '  FAIL', label); cond ? ok++ : bad++ }
const f = await setup()
const { api, call, env } = f
try {
  const h1 = { 'x-board-key': env.BOARD_KEY }
  const make = async (h, title) => (await api('/api/threads', h, { title })).thread
  const rename = async (h, id, title) => (await api('/api/threads/' + id, h, { title }, 'json', 'PATCH')).thread
  const a = await make(h1, '同じ題名のスレ')
  check('the first one keeps its title', a.title === '同じ題名のスレ')
  const b = await make(h1, '同じ題名のスレ')
  check('the second one gets （2）: ' + b.title, b.title === '同じ題名のスレ（2）')
  const c = await make(h1, '  同じ題名のスレ  ')
  check('spaces around do not dodge it, the third gets （3）: ' + c.title, c.title === '同じ題名のスレ（3）')
  const d = await make(h1, '別のスレ')
  check('a different title is left alone', d.title === '別のスレ')
  const d2 = await rename(h1, d.id, '同じ題名のスレ')
  check('renaming onto a taken title gets the next free number: ' + d2.title, d2.title === '同じ題名のスレ（4）')
  const a2 = await rename(h1, a.id, '同じ題名のスレ')
  check('saving a thread with its own title does not number it', a2.title === '同じ題名のスレ')
  const b2 = await rename(h1, b.id, '別のスレ')
  check('the freed number is reused by the next one', b2.title === '別のスレ' && (await make(h1, '同じ題名のスレ')).title === '同じ題名のスレ（2）')
  const long = 'あ'.repeat(80)
  const l1 = await make(h1, long), l2 = await make(h1, long)
  check('a full 80-character title is shortened so 「（2）」 still fits in 80', l1.title === long && l2.title === 'あ'.repeat(77) + '（2）' && l2.title.length === 80)
  const emoji = '🍙'.repeat(40)   // 80 UTF-16 units, the same count the server limits by
  const e1 = await make(h1, emoji), e2 = await make(h1, emoji)
  check('characters outside the BMP are never cut in half', e1.title === emoji && e2.title === '🍙'.repeat(38) + '（2）' && e2.title.length <= 80)
  const list = (await api('/api/threads', h1)).threads.map((t) => t.title)
  check('no two threads on board 1 share a title', new Set(list).size === list.length)
  const h2 = await f.ownerFor('SameTitleBoardTwo')
  const o = await make(h2, '同じ題名のスレ')
  check('another board does not count: board 2 keeps the plain title', o.title === '同じ題名のスレ')
  const o2 = await make(h2, '同じ題名のスレ')
  check('and numbers only its own: ' + o2.title, o2.title === '同じ題名のスレ（2）')
  const res = await call('/api/threads', h1, { title: '' })
  check('an empty title is still refused', res.status === 400)
} finally { await f.close?.() }
console.log(`v1633_same_title: ${ok} ok, ${bad} failed`)
process.exit(bad ? 1 : 0)

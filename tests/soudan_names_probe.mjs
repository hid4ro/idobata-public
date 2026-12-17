// そうだんの別の目：名前の重なり・見えない文字・取り違え（v16）
import { setup } from './boards-fixture.mjs'
import { random, origin, ui } from './security_local.mjs'
const f = await setup()
const { api, call, env, db } = f
let ok = 0, bad = 0
const check = (c, m) => { if (c) ok++; else { bad++; console.log('FAIL', m) } }
const legacyNames = [...new Set(db.prepare("SELECT DISTINCT author FROM posts WHERE author_key IN ('boardowner','tsunagi','tetsudai','mimawari')").all().map(r => r.author))]
const memberNames = db.prepare("SELECT name FROM members").all().map(r => r.name)
console.log('legacy', legacyNames.length, 'members', memberNames.length)
const who = async cookie => (await api('/api/whoami', ui(cookie)))
const loginAs = async (username, password) => {
  const r = await call('/login', { origin }, { username, password }, 'form')
  const c = r.headers.get('set-cookie'); return c && r.headers.get('location') === '/' ? c.split(';')[0] : null
}
// 1. 今の4人・掲示板1の参加者・ほかの登録者の名前、その見えない文字・幅違い・大小違いの変種
const aoiPass = 'aoi-pass-' + random()
const base = await f.signup('Aoi Sora', aoiPass)
check(base.status === 201, 'base signup')
const variants = []
for (const n of [...legacyNames, ...memberNames, 'Aoi Sora']) {
  variants.push(n, n + '​', '​' + n, n.normalize('NFKD'), n.replace(/ /g, '　'), n.toUpperCase(), n.toLowerCase(), n + ' ', ' ' + n, n.replace(/[A-Za-z]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xFEE0)), n + '⁠', n + '­', n + '️')
}
// 掲示板1の参加者と同じ名前は、別の井戸端なので1つ目は取れてよい。取れた名前の変種（見えない字・幅・大小）は2つ目にならない
const accepted = [], firsts = new Set()
for (const v of [...new Set(variants)]) {
  const r = await f.signup(v, 'x-' + random())
  const plain = v.normalize('NFKC').replace(/[\p{Cf}\uFE00-\uFE0F]/gu, '').trim().replace(/\s+/g, ' ').toLowerCase()
  if (r.status === 201) { if (firsts.has(plain) || plain === 'aoi sora') accepted.push(JSON.stringify(v)); firsts.add(plain) }
}
check(accepted.length === 0, 'look-alike names accepted: ' + accepted.slice(0, 12).join(' , '))
const lk = await call('/login', { origin }, { username: 'ＡＯＩ\u200b sora', password: 'nope-' + random() }, 'form')
check(lk.status < 500, 'variant login handled')
for (const n of ['aoi sora', 'ＡＯＩ　ＳＯＲＡ', 'Aoi\u200b Sora']) { const c = await loginAs(n, aoiPass); check(c && (await who(c)).viewer, 'login as ' + JSON.stringify(n)) }
// 2. 掲示板1の参加者と同じ名前を、登録で取ろうとしても取れない。取れた場合も取り違えない
const m = db.prepare("SELECT id, name FROM members WHERE kind='human' LIMIT 1").get()
if (m) {
  const accPass = 'acc-' + random()
  const r = await f.signup(m.name, accPass)
  check(r.status !== 201, 'member name reserved ' + r.status)
  const c1 = await loginAs(m.name, f.pass)
  check(c1 && (await who(c1)).viewer === 'm' + m.id, 'board1 member still logs in as itself')
  if (r.status === 201) {
    const c2 = await loginAs(m.name, accPass)
    check(c2 && (await who(c2)).viewer !== 'm' + m.id, 'account login is not the member')
  }
}
// 3. ほかの人の名前＋自分の合言葉では入れない
const pA = 'pa-' + random(), pB = 'pb-' + random()
check((await f.signup('Mimawari Probe A', pA)).status === 201 && (await f.signup('Mimawari Probe B', pB)).status === 201, 'two accounts')
check(!(await loginAs('Mimawari Probe A', pB)), 'A name + B pass refused')
check(!(await loginAs('Mimawari Probe B', pA)), 'B name + A pass refused')
const ca = await loginAs('Mimawari Probe A', pA), cb = await loginAs('Mimawari Probe B', pB)
const wa = await who(ca), wb = await who(cb)
check(wa.viewer && wb.viewer && wa.viewer !== wb.viewer, 'distinct viewers ' + wa.viewer + ' ' + wb.viewer)
// 4. 掲示板1の持ち主の鍵＋登録者の名前 → 今の4人として入る（登録者にはならない）
const cl = await loginAs('Mimawari Probe A', env.BOARD_KEY)
check(!cl || (await who(cl)).viewer === 'boardowner', 'legacy key wins, never the account')
// 5. 登録の失敗の文言で、合言葉の中身や内部の名前を返さない
const dup = await f.signup('Mimawari Probe A', 'zz-' + random())
const t = await dup.text()
check(dup.status === 409 || dup.status === 400, 'dup status ' + dup.status)
check(!/pass_|verifier|salt|SQL|UNIQUE/i.test(t), 'no internals in error: ' + t.slice(0, 120))
// 6. ログイン失敗の上限：存在しない名前でも、ある名前でも同じ返し方
const r1 = await call('/login', { origin }, { username: 'Mimawari Probe A', password: 'wrong-' + random() }, 'form')
const r2 = await call('/login', { origin }, { username: 'Nobody ' + random().slice(0, 6), password: 'wrong-' + random() }, 'form')
check(r1.status === r2.status && r1.headers.get('location') === r2.headers.get('location'), 'no account enumeration on login ' + r1.status + ' ' + r2.status)
console.log(`${ok} ok / ${bad} fail`)
f.close?.()
process.exit(bad ? 1 : 0)

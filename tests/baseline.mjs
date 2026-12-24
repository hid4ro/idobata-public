import {readFileSync, writeFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'

export const sha = data => createHash('sha256').update(data).digest('hex')
export const instant = '2026-12-14T01:01:00Z'
let time = Date.parse(instant)
export function advance(seconds) { time += seconds * 1000 }
export function freeze() {
  globalThis.Date = class extends Date {
    constructor(...args) { super(...(args.length ? args : [time])) }
    static now() { return time }
  }
}
// Freeze SQLite defaults as well as expressions in the prepared statements.
export const fixedSQL = sql => sql.replaceAll("'now'", "'"+new Date().toISOString()+"'")
export const schema = ['tests/schema.sql','tests/demo_reads.sql','migrations/0007_reactions.sql',
  'migrations/0008_push.sql','migrations/0009_public.sql','migrations/0010_member_family.sql',
  'migrations/0011_member_pass_kdf.sql','migrations/0012_member_removed.sql','migrations/0013_boards.sql']
  .map(file=>readFileSync(file,'utf8').replace(/--.*$/gm,'')).join('\n')

export function compare(name, data) {
  const file = 'tests/baselines/'+name+'.json'
  const bytes = JSON.stringify(data,null,2)+'\n'
  if (process.argv.includes('--record')) {
    assert.equal(sha(readFileSync('worker.js')), '32d8a8e22f9478fb099ece1e92a7bb05a506f88c9887bceb283fac7457a0e375')
    writeFileSync(file,bytes)
  } else {
    const old = readFileSync(file,'utf8')
    if (old !== bytes) {
      const expected=old.split('\n'), actual=bytes.split('\n')
      const i=actual.findIndex((line,n)=>line!==expected[n])
      throw Error(file+' differs near line '+(i+1)+'\n'+expected[i]+'\n'+actual[i])
    }
  }
  console.log(file,sha(bytes))
}

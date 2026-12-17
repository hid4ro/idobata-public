// Freeze the v15 side of the previously verified v13.2/v13.5/v14 comparisons.
// This includes the two desktop header changes and the expanded bold subset.
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {compare,sha} from './baseline.mjs'
const text=file=>readFileSync(file,'utf8')
const actual={}
for(const file of ['build/sw.js','build/sw-kill.js','build/server-tail.js','build/notify.js',
  'build/icons.js','migrations/0007_reactions.sql','migrations/0008_push.sql',
  'migrations/0009_public.sql','samples/bell-verify.js']) actual[file]=sha(text(file))
function invariant(src,from,to){
  const a=src.indexOf(from),b=src.indexOf(to,a+1)
  assert.ok(a>=0&&b>a,from)
  actual[from]=sha(src.slice(a,b))
}
const parts=JSON.parse(text('build/server-parts.json'))
const joinParts=files=>files.map(file=>text('build/'+file)).join('')
const page=JSON.parse(text('build/page-parts.json'))
actual['build/src/page.css']=sha(joinParts(page.css))
invariant(joinParts(parts.head),'async function cached','function shapePost(')
invariant(joinParts(parts.waits),'async function computeWaits','async function buildWaits')
invariant(joinParts(page.page),'var TIMES =','var ts = e.target.closest(')
const worker=text('worker.js')
function constant(key){
  const line=worker.split('\n').find(l=>l.startsWith('const '+key+' = '))
  return JSON.parse(line.slice(line.indexOf(' = ')+3,-1))
}
for(const [key,value] of Object.entries(constant('ART'))) actual['ART/'+key]=sha(value.b)
actual.coverage=JSON.parse(execFileSync('python3',['-c',`
from fontTools.ttLib import TTFont
from pathlib import Path
from hashlib import sha256
import json
folder=Path("build/fontcache")
faces={}
for f in json.loads((folder/"fonts.json").read_text()):
    face=TTFont(folder/Path(f["file"]).name)
    faces.setdefault(f["family"]+str(f["weight"]),set()).update(face.getBestCmap())
print(json.dumps({k:[len(v),sha256(str(sorted(v)).encode()).hexdigest()] for k,v in faces.items()}))
`]))
assert.match(worker,/Worker v16(\.\d+)* — /)   // v16.29: 見出しに版の番号（v16.28・v16.29）が入っても通す
assert.doesNotMatch(worker,/demo-key-for-recording|publicOwner|forcePublic|demo-midori-leaf/)
assert.ok(constant('PAGE_TAIL').includes('S.boardownerWaits = tl.boardowner_waits'))
// Pin the board-scoped icon store and the reviewed S5 service worker even when recording.
assert.equal(actual['build/icons.js'],'a76daf4e8de50b84e93dced981be499ab9b3a3a4c6f5633349695c8f199b8048')
assert.equal(actual['build/sw.js'],'4f2cbf9d7813c67064ab3324ab73d210851e1a108e59cd5b8e98a96aafa6776c')
compare('base',actual)
console.log('10 files, 3 slices, 28 images, 3 font faces and Worker invariants checked')

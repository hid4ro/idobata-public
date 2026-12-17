import { execFileSync as exec } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'

const expected = '44b9bcbb4145a20dffce43e31a0d3202869dc77d0a9d6f67f8273b219d8deb2c'
const manifest = readFileSync('build/inputs.sha256', 'utf8')
assert.equal(exec(process.execPath, ['build/inputs.cjs'], {encoding:'utf8'}), manifest, 'build inputs changed')
const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex')
assert.equal(hash('worker.js'), expected)
mkdirSync('.local', {recursive:true})
for (let pass = 1; pass <= 2; pass++) {
  const cwd = mkdtempSync('.local/build-')
  try {
    for (const line of manifest.trim().split('\n')) {
      const file = line.slice(66)
      const dst = join(cwd, file)
      mkdirSync(dirname(dst), {recursive:true})
      cpSync(file, dst)
    }
    exec(process.execPath, ['build/build.js'], {cwd})
    const built = join(cwd, 'worker.js')
    exec(process.execPath, ['--check', built])
    exec('cmp', ['worker.js', built])
    assert.equal(hash(built), expected)
    console.log('clean build', pass, 'cmp OK', readFileSync(built).length, expected)
  } finally {
    rmSync(cwd, {recursive:true})
  }
}

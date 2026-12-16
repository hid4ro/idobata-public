// readable.js <worker.js> : 読むための形にする。base64 の中身は「長さと sha256 の頭」に置きかえ、
// PAGE_HEAD / PAGE_TAIL（JSON の 1 行）はほどいて 1 行ずつにする。deploy には使わない。
const fs = require('fs'); const crypto = require('crypto');
const src = fs.readFileSync(process.argv[2], 'utf8').split('\n');
const out = [];
for (const line of src) {
  let m;
  if ((m = line.match(/^const (ART|FONTS|PUBLIC_FILES) = (\{.*\});\s*$/))) {
    const o = JSON.parse(m[2]);
    out.push(`const ${m[1]} = {  /* base64 は省略：名前・型・長さ・sha256 の頭だけ */`);
    for (const [k, v] of Object.entries(o)) {
      const w = Object.assign({}, v);
      if (typeof w.b === 'string') { const buf = Buffer.from(w.b, 'base64'); w.b = `<${buf.length} bytes sha256 ${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 16)}>`; }
      out.push(`  ${JSON.stringify(k)}: ${JSON.stringify(w)},`);
    }
    out.push('};');
  } else if ((m = line.match(/^const (PAGE_HEAD|PAGE_TAIL|CONSENT_HTML) = ("(?:[^"\\]|\\.)*");\s*$/))) {
    out.push(`const ${m[1]} = /* 読むために中身をほどいて表示（本物は JSON の 1 行） */`);
    for (const l of JSON.parse(m[2]).split('\n')) out.push('  | ' + l);
    out.push(`/* ${m[1]} ここまで */`);
  } else out.push(line);
}
process.stdout.write(out.join('\n'));

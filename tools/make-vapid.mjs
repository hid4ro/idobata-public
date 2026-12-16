// make-vapid.mjs — 井戸端の通知（Web Push）の VAPID の鍵を、手元で 1 組つくる（npm の部品なし。Node 18 以上の WebCrypto だけ）
//   node make-vapid.mjs            秘密の鍵を ./vapid-private.jwk.json（この人だけ読める 0600）に書き、公開の鍵と次の手順を表示する。
//                                  秘密の鍵の中身は画面に出さない。送る物・リポジトリにこのファイルを入れないこと（使ったら消す）。
//   node make-vapid.mjs --test     テスト用の使い捨ての 1 組を JSON で出す（本番には使わない）
import { webcrypto as C } from 'node:crypto';
import { writeFileSync, existsSync } from 'node:fs';
const b64u = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const kp = await C.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const jwk = await C.subtle.exportKey('jwk', kp.privateKey);
const pub = b64u(new Uint8Array(await C.subtle.exportKey('raw', kp.publicKey)));   // 65 バイト（04 + x + y）
const priv = JSON.stringify({ kty: 'EC', crv: 'P-256', d: jwk.d, x: jwk.x, y: jwk.y });
if (process.argv.includes('--test')) { process.stdout.write(JSON.stringify({ publicKey: pub, privateJwk: priv }) + '\n'); process.exit(0); }
const file = 'vapid-private.jwk.json';
if (existsSync(file)) { console.error(`${file} がもうある。前の鍵を使い終わってから消して、もう一度動かしてね（上書きはしない）`); process.exit(1); }
writeFileSync(file, priv, { mode: 0o600 });
console.log(`公開の鍵（VAPID_PUBLIC_KEY。人に見られてよい）:\n  ${pub}\n`);
console.log('手順（idobata-board の wrangler.toml があるフォルダで）:');
console.log(`  1. 秘密の鍵を Worker の secret に入れる（中身は画面に出ない）:\n       npx wrangler secret put VAPID_PRIVATE_KEY < ${file}`);
console.log(`  2. wrangler.toml に次の 2 行を足す（[vars] がもうあれば、その中に 1 行だけ）:\n       [vars]\n       VAPID_PUBLIC_KEY = "${pub}"`);
console.log(`  3. 入ったのを確かめたら、手元の ${file} を消す:  rm ${file}`);
console.log('  （鍵を替えると、登録してある端末は登録し直しになる）');

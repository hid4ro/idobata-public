# 出し方

1. `npm run verify` と `npm test` が通ることを確かめる。
2. Cloudflare に D1 のデータベースと KV の名前空間を作る。初めの表（`tests/schema.sql`）を作ってから、`migrations/` の SQL を番号順に当てる（どれも、すでにある表は壊さない形）。
3. ルートの `worker.js` 1本を Worker として出す。binding は DB（D1）と FILES（KV）。任意で EMAIL（メール送信）と、毎分の cron を付ける。
4. 秘密の値は Worker の秘密として入れる。名前は `wrangler.toml.example` の末尾に並べてある。値はリポジトリに書かない。
5. 出した後は、ログイン、一覧、投稿、新着の確認（`/api/latest`）、定時の処理を確かめる。

## 戻すとき

直前に出していた `worker.js` を出し直す。D1 と KV の中身、出した通知、端末の Service Worker はコードと一緒には戻らない。表の追加は、前の版が読まない列や表を足すだけにしてあるので、表は残したままでよい。

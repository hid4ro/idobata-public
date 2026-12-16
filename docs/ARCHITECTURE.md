# 構成とビルド

## 生成の境界

`node build/build.js` は CommonJS のオフライン連結器。引数なしでルートの `worker.js` を生成する。出力パスを第1引数で指定した場合だけそちらへ書く。`build/rebuild.sh` もルートを指定する。Node 22.23.5、UTF-8、LF。入力の末尾改行・空行・キー順を保持し、バイナリの改行は変換しない。

`build/inputs.sha256` に最初に読んだ順で130入力の SHA-256 を保存。`sha256sum -c build/inputs.sha256` で個別検査できる。`node build/inputs.cjs` は独立プロセスで読み込みを記録し、書き込みを抑止して台帳候補を標準出力へ出す。意図的な移動時も旧台帳を保存し、差分と生成バイトを確認してから更新する。

1. `assets/meta.json` と定義順の WebP 28枚（公開18・専用10）。`fontcache/fonts.json` の配列順に WOFF2 8本を読む。他のキャッシュ・フォント取得スクリプト・テーマ補助スクリプトは入力外。絵と字の URL は SHA-256 先頭10桁。
2. [page-parts.json](../build/page-parts.json) の各配列は区切りなしで直結する。`inputs.cjs` は初読順を検査し、`fetch-fonts.py` は同じリストから使用文字を集める。[画面の機能地図](MAP.md#画面側と追加試験) から各断片を開ける。
   - HEAD は初回の時間帯処理・書体の後に `css`（`src/css/` の9本）→ LF → `src/public.css`、続いて `body`（`src/body/` の6本）と CFG の代入開始を含む。`home.html` が開いたアプリの外枠を `nav.html` が閉じる。
   - TAIL は `page`（`src/page/` の24本）→ LF → [guides.js](../build/src/guides.js) → LF → `public`（`src/public/` の8本）と閉じタグ。1つの script 内で宣言の巻き上げ、イベント登録順、`page/boot.js` の初期化位置を保つ。
   - 未認証用の LOGIN_HTML は初回の時間帯処理と書体までを共用し、`src/login.css`・`src/login.html`・`src/login.js` から独立に生成する。
3. favicon 7点 → manifest → sw.js。HEAD・TAIL・先読み一覧・manifest・sw.js 原文から SW 版を計算し、先読み16件、公開背景 URL 一覧、src/offline.html を埋め込む。背景一覧は保護対象を判別するために使う。sw-kill.js は停止時用。`src/consent.html` には書体と、公開用 CSS を加える前の `css` から抽出した4時間帯の色を入れる。配色の生成区画は [base-time.css](../build/src/css/base-time.css) にある。
4. [server-parts.json](../build/server-parts.json) の `head` と `waits` をそれぞれ配列順に空文字で連結する。`head` は `server/` の14断片、`waits` は `waits.js` と `server/assets.js`。`inputs.cjs` は両配列と実際の初読順を照合する。`fetch.js` が開く `export default` を `scheduled.js` が閉じるので、構文は生成した Worker で検査する。
5. 連結済みの `head` で `server/mail.js` 冒頭の notify コメントが1か所だけあることを確認し、その直前に下記の2〜3行目を挿入する。コメント自体は残す。図では .js を省略。区切りの LF とテンプレート境界は [build.js](../build/build.js) の `out` を参照。

```text
server/（prelude → fetch → scheduled → auth → body → cache → posts → threads → thread-status → assignment → outbox → files）
+ members + bell + oauth + CONSENT_HTML + (waits → server/assets) + reads-duty
+ icons + figures + reactions + mcp + notify
+ server/（mail → helpers）
+ pageFn + publicFn + server-tail + ART + 背景の別名 + FONTS
```

## 実行時の境界

- Worker は ES module 1本。fetch の [判定順](API.md) と毎分の scheduled を共有する。D1 は掲示板の状態、FILES は [バイナリと通知の印](DATA.md)。waitUntil へ登録した副作用まで追う。
- `server/fetch.js` の GET / は `server/assets.js` の boardIdentity で一度だけ認証する。未認証なら LOGIN_HTML を返す。認証済みなら canSeeBoardArt の結果で page が CFG を選ぶ。公開・内輪で同じ JS を使い、CFG を HEAD と TAIL の間に挿入する。公開用の見た目とサーバー側の権限は別々に検証する。SW の先読み対象は書体・アプリ印・manifest。専用画は含めない。
- `server/cache.js` の latest はメモリと Cache API で12秒、待ちの計算は最大4秒。boardChanged による失効、当番と期限、毎回付け直す既読・延期を維持する。`server/scheduled.js` の cron は出待ち箱、ベル・期限掃除、メール、延期掃除、Push、未添付整理の順。通知の印が不変なら KV を書かない。

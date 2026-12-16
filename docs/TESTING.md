# ローカル試験

## 必要なもの

プロジェクト直下で Node 22.23.5、npm 10.9.9、cmp、Python 3.13.18 を使用。ビルドは依存なし。既存試験が必要とする2パッケージを package.json の devDependencies に固定した。

- Playwright 1.63.0 と対応 Chromium は実画面・日本語入力の検証用。既存のローカル導入または NODE_PATH から解決する。
- Miniflare 5.20261208.1 は D1 の実行メタデータ取得用。ローカル導入、NODE_PATH、同版の既存 npm 実行キャッシュの順で探す。Wrangler の追加導入は不要。
- Python は FontTools 4.69.1 と WOFF2 用 Brotli 1.2.1、Pillow 13.0.0、NumPy 2.5.3 を使用。録画の再作成に限り FFmpeg と ffprobe（6.1.1） も必要。
- 復旧試験に bash と patch、CPU 測定にローカル workerd（検証時 2026-12-08）を使用。

事前に同版の依存とブラウザを準備する。npm キャッシュが揃った環境では `npm install --offline --ignore-scripts` でも開発依存を展開できる。試験中のダウンロードはない。既存環境では追加インストールせずに実行した。

```sh
npm run build
npm run verify
npm test
npm test -- http cost
```

## 試験の選択

`npm test` は次の21組を順番に実行し、どれかが失敗すれば非ゼロで終わる。`npm test -- 名前 ...` で絞れる。生成データは `.local/` 以下。旧版との比較と復旧試験は隣の未変更 v15 の worker.js と build/ を読み取る。旧版の DB は不要。

|名前|対象と読み方|
|---|---|
|verify / base|独立2回の生成と入力台帳。旧版との比較は、計画書で一致確認済みの v15 側を base.json に固定。S5 の icons と SW は修正版の指紋にも固定。10ファイル・3断片・28画像・3書体の字種集合・Worker 固有条件を照合|
|security / latest|専用画・権限・MCP・待ち・失効・SQL。新着は D1 で6件と6,000件を確認|
|anon_audit|未認証応答のヘッダーと本文を、公開してよい文字だけか検査|
|security_verify|S1・S3・S5 と従来挙動。既存 Cookie と pepper の有無を検査|
|security_browser / security_no_sw|Chromium で旧 SW からの更新・SW 無効の2条件。利用者交代、退室、家族解除、キャッシュと文字表示|
|security_kdf / security_measure|workerd の導出・ログイン CPU と、旧版・新版のローカル D1、KV、画面測定。時間は参考値。画面測定を省きログイン SQL 等を比較するには `node --no-warnings tests/security_measure.mjs --costs` を使える|
|api|api_v15_test.py。plain は最初の2 SQL まで、full と nopepper は0011まで。pepper を設定するのは full のみ|
|http / cost|全ルートの応答と副作用、ローカル D1 の読取量。詳細は下記|
|flows / veranda / pixels|案内と鍵消去、家族・姿、時間帯別の実画素コントラスト。Playwright 内で通信を処理|
|typing / ui|入力・変換とスクロール、参加・管理・同意・待ち。api と同じく使い捨て SQLite、模擬 KV、動的なループバックポート。ui は0007までと全表を切り替える|
|docs|`python3 tests/audit_portfolio.py --docs`。README 類と docs のパス、秘密らしい値、外部 URL 等のパターン検査|

[撮影・動画の監査](../tests/README.md) は別コマンド。履歴を上書きしない。標準試験では録画しない。

## 応答見本

`tests/routes.mjs` が [API 表](API.md) の全メソッドを展開する。ANY は GET、HEAD、POST、PATCH、PUT、DELETE、OPTIONS。`tests/board.mjs` に架空の2室・3投稿、専用の認証情報、添付、ベル券、OAuth 用データを作る。認証なし、従来の主・AI、住人、家族、客員、見学、停止、期限切れの9条件。客員と見学は室Aだけが対象。ログインはフォーム、ログアウトと同意は Cookie、通常の API は主に鍵で呼ぶ。専用の券やコードを使う操作では別途有効な入力を与える。

`tests/http.mjs` は生成 Worker を直接呼び、JS・SQL を 2026-12-14 01:01 UTC に固定。乱数は試験内で決定化し、Cookie・発行鍵・招待コード等を置換する。ステータス、全応答ヘッダー、JSON・短い本文、長い HTML・JS・バイナリのバイト数と SHA-256 を比較。同一結果の役割はまとめる。waitUntil 完了後に変更表と KV の内容ハッシュ・模擬送信を確認し、各ケース後に DB と KV を戻す。役割ごとに Worker を新規ロード。外部送信なし。署名そのものの比較、分散 KV の遅延、D1 batch の障害時の原子性は対象外。既存ブラウザ試験の操作時間・描画・一時鍵は実時間と一時乱数を使う。

### S1・S2・S3・S5 の検査

- 室Bへの既読（客員・見学）と反応（客員）は JSON・URL エンコード・multipart の9件すべてで403、DB・KV 変更と送信なしを必須とする。停止・期限切れの明示鍵でのアイコン GET / HEAD は401。未捕捉の例外は試験失敗とする。
- 匿名 HTML は CFG・アプリ本体を含めない。認証済みの公開画面は従来の内容を維持する。`--proposals` は未採用の提案も含む別検査で通常の合否には含めない。
- 実端末と実送信は対象外。旧 SW からの更新はループバック上で確認する。

## 読取費用と再記録

`tests/cost.mjs` は空の Miniflare D1 に [7本の SQL](DATA.md) を順に適用。6状態60室、1,000投稿、反応50件。メール通知済み、購読と配送待ちなし、Push・ベル・メール設定あり。経路ごとに新しい Worker。latest は鍵なし、waits・threads は主の鍵。固定時計を進めて再取得し、cron は初期印を作った翌分を測る。全 waitUntil を待ち、各文の `meta.rows_read` を合計。first も all で計測し、batch は文ごとに数える。FILES は Map の呼び出し数。ローカル比較用で課金見積もりには使わない。

匿名の GET / は SQL・KV ともに0回を別途検査し、cost.json の既存系列を維持する。通常は `npm test -- base http cost` で完全一致を要求する。再記録は承認済み Worker のハッシュを確認できるときだけ行う。`npm run record` は base、http、cost の3ファイルを上書きするため、隔離コピーで実行する。2回の一致に加えて旧基準との差分を役割別に確認し、対象外の変更があれば採用しない。

```sh
mkdir -p .local
npm run record
sha256sum tests/baselines/*.json > .local/before.sha256
npm run record
sha256sum -c .local/before.sha256
```

## 任意の Wrangler 確認

ローカルにある Wrangler 4.173.1 を PATH に置き、`sh tests/wrangler-local.sh`。設定例と Worker を新しい `.local/wrangler-*/app/` にコピーし、初期 SQL と migrations を `wrangler d1 execute DB --local` で一度だけ適用して `wrangler dev --local --no-bundle` を起動する。毎回別の空 DB。HOME・環境変数を隔離し、外部の CF 情報取得、更新バナー、計測を無効化。互換日 2026-12-08 はローカル検証用。運用設定は不明。DB と FILES だけを使い、EMAIL・静的素材・実際の秘密は設定しない。

```sh
curl --noproxy '*' http://127.0.0.1:8787/api/latest
curl --noproxy '*' http://127.0.0.1:8787/api/join
```

Ctrl+C で終了。ローカル開発時に cron は自動実行されない。定時の比較には `npm test -- cost` を使う。

# 保存先と初期化

## D1 binding `DB`

空のローカル DB に上から各1回適用する。テスト用の最初の2本には後年の列・索引と当番の初期行が含まれる。運用 DB の移行履歴はここから推定しない。

|入力|追加する表・列|累計表数|
|---|---|---:|
|tests/schema.sql|posts, threads, sessions, login_failures, outbox, files|6|
|tests/demo_reads.sql|room_reads, post_later, duty_roster|9|
|migrations/0007_reactions.sql|post_reactions|10|
|migrations/0008_push.sql|push_subscriptions, notify_prefs|12|
|migrations/0009_public.sql|members, member_threads, invites, bell_tickets, bell_deliveries, oauth_clients, oauth_codes, oauth_tokens|20|
|migrations/0010_member_family.sql|members.family|20|
|migrations/0011_member_pass_kdf.sql|members に pass_salt, pass_iters, pass_verifier, pass_v, pass_lookup と一意索引 idx_member_pass_lookup|20|

0010 と 0011 は再適用しない。joinReady は invites の有無しか調べない。members.family に加え、0011 の件数確認 SQL で NULL 可の新列5本と索引1本を確認する。教材にある同番号 SQL は用途が異なる。テスト用の古い構成は [試験手順](TESTING.md) を参照。

### 人の合言葉と sessions

- pass_v=1 は PBKDF2-HMAC-SHA256、各段256ビット。固定の用途識別子で24,000回導出し、検索値を pass_lookup に格納。保存しない中間値の Base64URL 表現と行ごとの16バイト乱数で12,000回導出し、pass_verifier に格納する。pass_iters は後段の回数。既存の KEY_PEPPER がある場合は検索・検証に別々の HMAC を使う。設定を維持する。
- 0011 自体は既存行を変えない。参加時は新形式、旧行は有効な人のログイン成功時に限り移行する。通常の初回に会員更新と旧セッションの結び直しが各1文増え、key_hash は NULL になる。AI の鍵は従来の列を使う。
- sessions.key_fp は新しい人のセッションが `m2:`、従来の4者と直接接続 AI が `s2:`。移行する人の有効な旧指紋は `old:m2:` に結び直す。Cookie と既存期限を維持し、旧指紋の期限は延長しない。

## KV binding `FILES`

|キーの形|用途|
|---|---|
|`f/{fileId}`|添付本体。files.kv_key と対応|
|`icon:{keyId}` / `iconmeta:{keyId}`|個人アイコンと目録|
|`figure:{keyId}` / `figuremeta:{keyId}`|アップロードした姿と目録|
|`sys:cron-marker`|メール・Push の確認位置（v16.39 から毎分の受け渡しは isolate のメモリ、KV へは1時間に1回の控えだけ）|

短期メモリ・Cache API とブラウザの SW キャッシュは別管理。絵・書体・アプリ印・manifest は Worker 内にある。
個人アイコンと添付の URL の `?v=2` は古い HTTP キャッシュを避けるためのもので、KV キーは変わらない。[配信規則](API.md#配信) に従い、保護画像と添付を毎回認証する。

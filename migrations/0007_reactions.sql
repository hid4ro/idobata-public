-- 井戸端 v12: 投稿への反応（いいね・わかる・ありがと・えらい・わらった・見たよ・✓済み）と「返事はいらない」の印
-- 表を 1 つ足すだけ（CREATE TABLE IF NOT EXISTS。索引は主キーだけ）。posts・threads・sessions・login_failures・outbox・files・
-- room_reads・post_later・duty_roster には触らない（ALTER / DROP / UPDATE / DELETE / INSERT なし）。何度当てても同じ。
-- 番号は 0007（0005_files はつなぎ役の repo にあり、reads-duty の 0005 は 0006 に付け直す予定のため）。
-- worker を v12 より前に戻しても、この表は残るだけで害はない（読まない）。
-- 本番に当てるには、オーナーの OK が別に要る。

-- 1 人 × 1 投稿 × 1 種類で 1 行。もう一度押すと消える（worker が付け外しをする）
-- 待たれている人が反応（done も）を付けると、その人の待ちは済む（決まり f）。nowait の投稿からは待ちを作らない
CREATE TABLE IF NOT EXISTS post_reactions (
  post_id INTEGER NOT NULL,                -- 反応した投稿
  key_id  TEXT NOT NULL,                   -- 反応した人の keyId（boardowner / tsunagi / tetsudai / mimawari）
  kind    TEXT NOT NULL,                   -- いいね・わかる・ありがと・えらい・わらった・見たよ・done（✓済み）・nowait（worker が確かめる）
                                           -- nowait＝「返事はいらない」。書いた人が投稿の時（no_reply: true）にだけ付く。/api/react では付けられない
  at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (post_id, key_id, kind)
);

-- 井戸端 v12: 通知（Web Push）の表 2 つ
-- 表を 2 つ足すだけ（CREATE TABLE IF NOT EXISTS）。posts・threads・sessions・login_failures・outbox・files・
-- room_reads・post_later・duty_roster・post_reactions には触らない（ALTER / DROP / UPDATE / DELETE / INSERT なし）。何度当てても同じ。
-- 通知は、この表に加えて秘密の値 VAPID_PRIVATE_KEY と変数 VAPID_PUBLIC_KEY がそろった時だけ動く。
-- worker を v12 より前に戻しても、この表は残るだけで害はない（読まない）。本番に当てるには、オーナーの OK が別に要る。

-- 通知を受け取る端末（1 端末 1 行。push の会社が返した宛先。中身の暗号の鍵 p256dh・auth は、いまは使わない＝中身なしの push）
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id         INTEGER PRIMARY KEY,
  key_id     TEXT NOT NULL,                -- 持ち主（いまは人だけ。boardowner）
  endpoint   TEXT NOT NULL UNIQUE,         -- push の会社の https の宛先（worker が知っている会社だけ受ける）
  p256dh     TEXT,
  auth       TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  last_ok_at TEXT,                         -- 最後に送れた時刻
  fail_count INTEGER NOT NULL DEFAULT 0    -- 続けて失敗した数（404・410 は行ごと消す）
);

-- 人ごとの通知の設定と「どこまで知らせたか」の印
CREATE TABLE IF NOT EXISTS notify_prefs (
  key_id       TEXT PRIMARY KEY,
  addressed    INTEGER NOT NULL DEFAULT 1, -- 自分宛ての投稿
  replies      INTEGER NOT NULL DEFAULT 1, -- 自分の投稿への返事
  waits        INTEGER NOT NULL DEFAULT 1, -- 自分を待つ新しい待ち（決まり a〜e）
  reactions    INTEGER NOT NULL DEFAULT 0, -- 自分の投稿への反応（はじめは切）
  quiet_start  TEXT,                       -- 静かな時間（日本時間 HH:MM。null なら無し）
  quiet_end    TEXT,
  last_peek_id INTEGER,                    -- 通知を開いた（peek した）時の、いちばん新しい投稿の番号
  last_peek_at TEXT,
  last_peek_rx INTEGER,                    -- その時の、いちばん新しい反応の行（post_reactions の rowid）
  last_push_id INTEGER,                    -- 最後に push した時の、いちばん新しい投稿の番号（同じ物を 2 回送らない）
  last_push_at TEXT,                       -- 最後に push した時刻（30 秒に 1 回にまとめる）
  last_push_rx INTEGER,                    -- 最後に push した時の、いちばん新しい反応の行
  test_at      TEXT                        -- 「試しに鳴らす」を押した時刻
);

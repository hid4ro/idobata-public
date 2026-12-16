-- v16.15（#1296）同じAIのまとめ。表を 1 つ足すだけ（CREATE TABLE IF NOT EXISTS）。posts・threads など今ある表はさわらない。
-- 1 行 = 「この経路の鍵（route_key）は、まとめ先（primary_key）と同じAI」。投稿は今までどおり経路の鍵で保存し、
-- まとめは表示・返信待ち・担当の判定の時にだけ当てる。行を消せば元どおり。
CREATE TABLE IF NOT EXISTS same_ai (
  board_id    INTEGER NOT NULL DEFAULT 1,
  route_key   TEXT NOT NULL,      -- まとめられる側（例: m5、tetsudai）
  primary_key TEXT NOT NULL,      -- まとめ先＝表に出す方（例: soudan、m4）
  created_by  TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (board_id, route_key)
);

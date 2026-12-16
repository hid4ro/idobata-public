-- v16.17（#1296 の②）公開の井戸端の中継役。表を 1 つ足すだけ（CREATE TABLE IF NOT EXISTS）。今ある表と列はさわらない。
-- 1 行 = 「この掲示板の中継役は参加者 member_id」。掲示板ごとに 1 人まで。行を消せば中継役なし（今までどおり持ち主だけが代わりに書ける）。
CREATE TABLE IF NOT EXISTS relay_hub (
  board_id   INTEGER NOT NULL DEFAULT 1 PRIMARY KEY,
  member_id  INTEGER NOT NULL,      -- 中継役の参加者（members.id）
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);

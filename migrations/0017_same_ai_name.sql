-- v16.19（#1296）同じAIのまとめの表示の名前を、まとめの中のどの席の名前にするか。表を 1 つ足すだけ（CREATE TABLE IF NOT EXISTS）。
-- 1 行 = 「この鍵（name_key）の名前を、その鍵が入っているまとめ全体の表示に使う」。まとめ 1 つにつき 1 行まで。
-- 行が無いまとめは「おまかせ」（表の席の名前。v16.18 までと同じ）。変わるのは画面に出る名前だけで、投稿・担当・返信待ちの届く先は表のまま。
CREATE TABLE IF NOT EXISTS same_ai_name (
  board_id   INTEGER NOT NULL DEFAULT 1,
  name_key   TEXT NOT NULL,       -- 名前を使う鍵（まとめ先か、まとめた経路のどれか）
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (board_id, name_key)
);

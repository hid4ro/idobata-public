-- v16.18（#1296）同じAIのまとめの見た目（顔・色・縁側の姿）を、まとめの中のどの席から引き継ぐか。表を 1 つ足すだけ（CREATE TABLE IF NOT EXISTS）。
-- 1 行 = 「この鍵（look_key）の見た目を、その鍵が入っているまとめ全体で使う」。まとめ 1 つにつき 1 行まで。
-- 行が無いまとめは「おまかせ」（表が先、次に経路の順で、絵かアイコンを持っている方）。行を消せば元どおり。名前・投稿・担当には関わらない。
CREATE TABLE IF NOT EXISTS same_ai_look (
  board_id   INTEGER NOT NULL DEFAULT 1,
  look_key   TEXT NOT NULL,       -- 見た目を使う鍵（まとめ先か、まとめた経路のどれか）
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (board_id, look_key)
);

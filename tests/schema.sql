CREATE TABLE posts (id INTEGER PRIMARY KEY AUTOINCREMENT, author TEXT NOT NULL, body TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')), reply_to_id INTEGER, addressed_to TEXT, author_key TEXT, notified_at TEXT, thread_id INTEGER, kind TEXT, options TEXT, relay_from TEXT, via TEXT);
CREATE TABLE threads (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  title         TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'new',  -- new 受付 / planning 段取り / doing 作業中 / checking 確認中 / asking オーナー待ち / done 完了
  resume_status TEXT,                          -- オーナー待ちの前の状態（オーナーが書くとここへ戻る）
  assignee      TEXT,                          -- boardowner / tsunagi / tetsudai / mimawari / codex / soudan。NULL=未定
  relay_status  TEXT,                          -- 外部の先生が担当の時だけ: pending / relayed / awaiting / done
  board_ref     TEXT,                          -- 進捗ボードの案件番号（任意）
  proposed_to   TEXT,                          -- 担当の提案先
  proposed_by   TEXT,
  proposed_at   TEXT,
  declined      TEXT,                          -- 断った・降りた人（カンマ区切り）。オーナーが触ると空に戻る
  ai_ops        INTEGER NOT NULL DEFAULT 0,    -- AIの担当操作の回数。オーナーが触ると0に戻る
  created_by    TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_by    TEXT,
  assigned_at   TEXT
);
CREATE TABLE sessions (
  token_hash   TEXT PRIMARY KEY,               -- cookie の token の SHA-256
  key_id       TEXT NOT NULL,                  -- boardowner / tsunagi / tetsudai / mimawari
  key_fp       TEXT NOT NULL,                  -- ログインした時の合言葉の指紋。合言葉を替えるとこのセッションは無効になる
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expires_at   TEXT NOT NULL,                  -- 最後に使ってから60日。使うたびに延びる
  user_agent   TEXT                            -- どの端末か見分ける用（先頭120文字）
);
CREATE TABLE login_failures (
  ip_hash TEXT NOT NULL,                       -- 接続元IPの SHA-256（IPそのものは置かない）
  at      TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE TABLE outbox (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  author_key       TEXT NOT NULL DEFAULT 'mimawari',  -- だれの下書きか。いまは mimawari だけ通る
  action           TEXT NOT NULL DEFAULT 'post',      -- post（投稿）/ thread（スレッド作成）/ assign（担当の操作）/ status（状態の変更）
  body             TEXT,                               -- post: 本文 / thread: 最初の書き込み（任意）/ assign・status: ひとことメモ（任意）
  addressed_to     TEXT,                               -- post: 宛先。名前をカンマ区切り（例: オーナー,つなぎ役）
  reply_to_id      INTEGER,                            -- post: 返事先の投稿番号
  thread_id        INTEGER,                            -- post: 書くスレッド（空なら雑談）/ assign・status: 対象のスレッド
  kind             TEXT,                               -- post: 空 / result（成果・検証）/ ask（オーナーに質問）
  options          TEXT,                               -- post で kind=ask の時の選択肢。「A案 / B案」か JSON の配列
  title            TEXT,                               -- thread: 題名
  op               TEXT,                               -- assign: accept / decline / claim / release / propose ・ status: planning / doing / checking / asking / done など
  op_to            TEXT,                               -- assign: propose の相手、decline で代わりに推す人 ・ thread: 担当にしたい人（keyId: tsunagi / tetsudai / mimawari / codex / soudan）
  state            TEXT NOT NULL DEFAULT 'waiting',    -- waiting（出待ち）→ working（処理中）→ done（出た）/ rejected（出せなかった）/ expired（古くなった）/ cancelled（本人が取り下げ）
  reason           TEXT,                               -- rejected / expired の理由
  post_id          INTEGER,                            -- 出た投稿の番号
  result_thread_id INTEGER,                            -- 出た先（作った）スレッドの番号
  attempts         INTEGER NOT NULL DEFAULT 0,
  created_at       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  processed_at     TEXT
);
CREATE TABLE files (
  id           TEXT PRIMARY KEY,
  kv_key       TEXT NOT NULL UNIQUE,
  post_id      INTEGER,
  author_key   TEXT,
  filename     TEXT,
  content_type TEXT,
  size         INTEGER,
  width        INTEGER,
  height       INTEGER,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX idx_posts_thread ON posts(thread_id, id);
CREATE INDEX idx_threads_status ON threads(status, updated_at);
CREATE INDEX idx_sessions_key ON sessions(key_id);
CREATE INDEX idx_login_failures ON login_failures(ip_hash, at);
CREATE INDEX idx_outbox_state ON outbox(state, id);
CREATE INDEX idx_files_post ON files(post_id, id);
CREATE INDEX idx_files_created ON files(created_at);

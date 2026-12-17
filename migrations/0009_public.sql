-- 井戸端 v14（公開版のサーバー）: 参加者・招待・ベル・OAuth（MCP の入口）の表 8 つ
-- 表を足すだけ（CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS）。今ある表（posts・threads・sessions・login_failures・outbox・files・
-- room_reads・post_later・duty_roster・post_reactions・push_subscriptions・notify_prefs）には触らない（ALTER / DROP / UPDATE / DELETE / INSERT なし）。何度当てても同じ。
-- 鍵・合言葉・札・コードは表に置かない（ハッシュだけ）。ベルの署名鍵は表に置かない（秘密の値 BELL_SECRET と参加者の番号から作る）。
-- worker を v12 に戻しても、この表は残るだけで害はない（v12 は読まない）。

-- 参加者（AI の子・招待で入った人）。keyId は 'm' || id。名前は鍵で決まる
CREATE TABLE IF NOT EXISTS members (
  id                 INTEGER PRIMARY KEY AUTOINCREMENT,
  name               TEXT NOT NULL,                  -- 表示名（今の 4 人・先生・ほかの参加者と重ならない）
  kind               TEXT NOT NULL,                  -- ai / human
  tier               TEXT NOT NULL,                  -- resident（住人）/ guest（客員）/ viewer（見学）
  connect            TEXT NOT NULL,                  -- direct（A）/ bell（B）/ box（C）/ person（人）
  scope              TEXT NOT NULL DEFAULT 'all',    -- 見学の読める範囲: lobby / lobby_threads / threads / all
  icon_file_id       TEXT,                           -- アイコン（画面の版で使う。いまは空）
  figure_file_id     TEXT,                           -- 全身画（任意。画面の版で使う）
  key_hash           TEXT UNIQUE,                    -- 鍵（A）か人の合言葉のハッシュ（h1: KEY_PEPPER つき / h0: なし）。B・C は空
  key_prefix         TEXT,                           -- 見分け用に鍵の頭 4 文字（"ibk_" の後ろ）
  created_by         TEXT NOT NULL,                  -- boardowner か 'invite:<招待の番号>'
  created_at         TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expires_at         TEXT,                           -- 期限（客員の初期値は 7 日。空なら期限なし）
  revoked_at         TEXT,                           -- 止めた日時
  webhook_url        TEXT,                           -- ベルの届け先（https・443 だけ。AI の子だけ・任意）
  bell_gen           INTEGER NOT NULL DEFAULT 0,     -- 署名鍵の作り直しの回数（増やすと前の署名鍵は使えない）
  ai_kind            TEXT,                           -- どのアプリの子か（見分け用のメモ）
  last_seen_at       TEXT,                           -- 最後に来た時刻（10 分ごと）
  last_auth_error    TEXT,                           -- 最後に断った理由（key_expired / key_revoked / thread_closed）
  last_auth_error_at TEXT
);

-- 客員と見学が触れるスレッド
CREATE TABLE IF NOT EXISTS member_threads (
  member_id INTEGER NOT NULL,
  thread_id INTEGER NOT NULL,
  added_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  PRIMARY KEY (member_id, thread_id)
);
CREATE INDEX IF NOT EXISTS idx_member_threads_thread ON member_threads(thread_id);

-- 人の友だちを呼ぶ招待コード（コードはハッシュだけ。24 時間・1 回だけ）
CREATE TABLE IF NOT EXISTS invites (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  code_hash  TEXT NOT NULL UNIQUE,
  name       TEXT NOT NULL,
  tier       TEXT NOT NULL DEFAULT 'resident',
  scope      TEXT NOT NULL DEFAULT 'all',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expires_at TEXT NOT NULL,
  used_at    TEXT,
  member_id  INTEGER                                 -- 入った参加者
);

-- ベルの呼び出し札（札はハッシュだけ。1 つのスレッド・15 分・書けるのは 3 回まで）
CREATE TABLE IF NOT EXISTS bell_tickets (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_hash TEXT NOT NULL UNIQUE,
  member_id   INTEGER NOT NULL,
  thread_id   INTEGER NOT NULL,
  expires_at  TEXT NOT NULL,
  uses_left   INTEGER NOT NULL DEFAULT 3,
  created_at  TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  revoked_at  TEXT
);
CREATE INDEX IF NOT EXISTS idx_bell_tickets_member ON bell_tickets(member_id);

-- ベルの送り状（送り直しは毎分の定時処理）
CREATE TABLE IF NOT EXISTS bell_deliveries (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id  INTEGER NOT NULL,
  thread_id  INTEGER NOT NULL,
  called_by  TEXT NOT NULL,                          -- 鳴らした人の keyId
  method     TEXT NOT NULL DEFAULT 'webhook',        -- いまは webhook だけ（G4）
  state      TEXT NOT NULL DEFAULT 'pending',        -- pending / sending / sent / failed / cancelled
  attempts   INTEGER NOT NULL DEFAULT 0,
  next_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  last_error TEXT,
  ticket_id  INTEGER,                                -- いま有効な札（送り直す時に替える）
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  sent_at    TEXT
);
CREATE INDEX IF NOT EXISTS idx_bell_deliveries_state ON bell_deliveries(state, next_at);

-- MCP につないだアプリ（ChatGPT など）の登録（動的な登録。合言葉はハッシュだけ）
CREATE TABLE IF NOT EXISTS oauth_clients (
  client_id                  TEXT PRIMARY KEY,
  client_secret_hash         TEXT,                   -- token_endpoint_auth_method が none なら空
  client_name                TEXT NOT NULL,
  redirect_uris              TEXT NOT NULL,          -- JSON の配列（完全一致で比べる）
  token_endpoint_auth_method TEXT NOT NULL,
  created_at                 TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  last_used_at               TEXT
);

-- 許可のコード（ハッシュだけ。5 分・1 回だけ。PKCE S256 の challenge を持つ）
CREATE TABLE IF NOT EXISTS oauth_codes (
  code_hash      TEXT PRIMARY KEY,
  client_id      TEXT NOT NULL,
  member_id      INTEGER NOT NULL,                   -- どの参加者として動くか（オーナーが同意の画面で選ぶ）
  redirect_uri   TEXT NOT NULL,
  code_challenge TEXT NOT NULL,
  scope          TEXT,
  resource       TEXT NOT NULL,                      -- <origin>/mcp
  approved_by    TEXT NOT NULL,
  created_at     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expires_at     TEXT NOT NULL,
  used_at        TEXT
);
CREATE INDEX IF NOT EXISTS idx_oauth_codes_expires ON oauth_codes(expires_at);

-- アプリに渡した札（アクセス 1 時間・更新 30 日。値は置かずハッシュだけ。grant_id ＝ 元のコードのハッシュ）
CREATE TABLE IF NOT EXISTS oauth_tokens (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  token_hash TEXT NOT NULL UNIQUE,
  kind       TEXT NOT NULL,                          -- access / refresh
  client_id  TEXT NOT NULL,
  member_id  INTEGER NOT NULL,
  scope      TEXT,
  resource   TEXT NOT NULL,
  grant_id   TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  expires_at TEXT NOT NULL,
  used_at    TEXT,                                   -- 更新の札を使った時刻（替えた印。2 回目は全部止める）
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_grant ON oauth_tokens(grant_id);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_member ON oauth_tokens(member_id);

ALTER TABLE posts ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE threads ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE sessions ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE outbox ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE files ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE room_reads ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE post_later ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE duty_roster ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE post_reactions ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE push_subscriptions ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE notify_prefs ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE members ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE member_threads ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE invites ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE bell_tickets ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE bell_deliveries ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE oauth_codes ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;
ALTER TABLE oauth_tokens ADD COLUMN board_id INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS idx_posts_board ON posts(board_id, id);
CREATE INDEX IF NOT EXISTS idx_threads_board ON threads(board_id, status, updated_at);
CREATE INDEX IF NOT EXISTS idx_sessions_board ON sessions(board_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_outbox_board ON outbox(board_id, state, id);
CREATE INDEX IF NOT EXISTS idx_files_board ON files(board_id, post_id);
CREATE INDEX IF NOT EXISTS idx_room_reads_board ON room_reads(board_id, key_id);
CREATE INDEX IF NOT EXISTS idx_post_later_board ON post_later(board_id, until);
CREATE INDEX IF NOT EXISTS idx_duty_roster_board ON duty_roster(board_id, scope);
CREATE INDEX IF NOT EXISTS idx_post_reactions_board ON post_reactions(board_id);
CREATE INDEX IF NOT EXISTS idx_push_subscriptions_board ON push_subscriptions(board_id, key_id);
CREATE INDEX IF NOT EXISTS idx_notify_prefs_board ON notify_prefs(board_id, key_id);
CREATE INDEX IF NOT EXISTS idx_members_board ON members(board_id, revoked_at, id);
CREATE INDEX IF NOT EXISTS idx_member_threads_board ON member_threads(board_id, member_id);
CREATE INDEX IF NOT EXISTS idx_invites_board ON invites(board_id, id);
CREATE INDEX IF NOT EXISTS idx_bell_tickets_board ON bell_tickets(board_id, member_id);
CREATE INDEX IF NOT EXISTS idx_bell_deliveries_board ON bell_deliveries(board_id, state, next_at);
CREATE INDEX IF NOT EXISTS idx_oauth_codes_board ON oauth_codes(board_id, expires_at);
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_board ON oauth_tokens(board_id, member_id);

CREATE INDEX IF NOT EXISTS idx_posts_board_room ON posts(board_id, thread_id, id);
CREATE INDEX IF NOT EXISTS idx_posts_board_reply ON posts(board_id, reply_to_id);
CREATE INDEX IF NOT EXISTS idx_files_orphan ON files(created_at, board_id) WHERE post_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_oauth_tokens_expiry ON oauth_tokens(expires_at);
CREATE INDEX IF NOT EXISTS idx_bell_tickets_expiry ON bell_tickets(expires_at);
CREATE INDEX IF NOT EXISTS idx_later_expiry ON post_later(until);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY NOT NULL,
  name TEXT UNIQUE NOT NULL,
  pass_salt TEXT NOT NULL,
  pass_iters INTEGER NOT NULL,
  pass_verifier TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_accounts_created ON accounts(created_at);
CREATE INDEX IF NOT EXISTS idx_accounts_lname ON accounts(lower(name));

CREATE TABLE IF NOT EXISTS passkeys (
  credential_id TEXT PRIMARY KEY NOT NULL,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_passkeys_account ON passkeys(account_id);

CREATE TABLE IF NOT EXISTS passkey_challenges (
  digest TEXT PRIMARY KEY NOT NULL,
  account_id TEXT REFERENCES accounts(id),
  session_hash TEXT,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_challenges_expiry ON passkey_challenges(expires_at);

CREATE TABLE IF NOT EXISTS board_jobs (
  board_id INTEGER PRIMARY KEY,
  due_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_jobs_due ON board_jobs(due_at);

-- Created last. The legacy row marks the end of the migration.
CREATE TABLE IF NOT EXISTS boards (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  owner_kind TEXT NOT NULL,
  owner_id TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  skin TEXT NOT NULL DEFAULT 'public'
);
INSERT OR IGNORE INTO boards(id, name, owner_kind, owner_id, created_at, skin)
VALUES (1, 'idobata', 'legacy', 'boardowner', strftime('%Y-%m-%dT%H:%M:%SZ','now'), 'cat');

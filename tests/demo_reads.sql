CREATE TABLE IF NOT EXISTS room_reads (
  key_id       TEXT NOT NULL,
  room         TEXT NOT NULL,
  last_post_id INTEGER NOT NULL,
  at           TEXT NOT NULL,
  PRIMARY KEY (key_id, room)
);


CREATE TABLE IF NOT EXISTS post_later (
  post_id INTEGER NOT NULL,
  key_id  TEXT NOT NULL,
  until   TEXT NOT NULL,
  at      TEXT NOT NULL,
  PRIMARY KEY (post_id, key_id)
);


CREATE TABLE IF NOT EXISTS duty_roster (
  scope      TEXT PRIMARY KEY,
  mode       TEXT NOT NULL,
  members    TEXT NOT NULL,
  updated_by TEXT,
  updated_at TEXT
);
INSERT INTO duty_roster(scope,mode,members) VALUES ('lobby','fixed','');

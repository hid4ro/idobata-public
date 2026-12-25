-- 井戸端 v16.51（2026-12-25、D1 無料枠の1日読み取り上限を超えた件。つなぎ役 #3241・#3243）：読み取りを減らす索引 4 本。
-- 本番へはつなぎ役が先に当てた（#3243）。ここはその記録で、同じ物を IF NOT EXISTS で書く。何度当てても同じ。表・行には触らない。
-- ・posts(board_id, created_at, id)：待ちの 7 日分（waitRecent）を created_at の範囲で読む
-- ・post_reactions(board_id, post_id)：投稿ごとの反応を引く
-- ・room_reads(board_id, key_id, room)：人ごと・部屋ごとの既読を引く
-- ・post_later(board_id, post_id, key_id)：投稿ごとの「あとで」を引く
CREATE INDEX IF NOT EXISTS idx_posts_board_created_id ON posts(board_id, created_at, id);
CREATE INDEX IF NOT EXISTS idx_post_reactions_board_post ON post_reactions(board_id, post_id);
CREATE INDEX IF NOT EXISTS idx_room_reads_board_key_room ON room_reads(board_id, key_id, room);
CREATE INDEX IF NOT EXISTS idx_post_later_board_post_key ON post_later(board_id, post_id, key_id);

-- v15.1：止めた参加者を一覧から消す（#958）。members に列を1つ足すだけ。今ある行も投稿も変えない
ALTER TABLE members ADD COLUMN removed_at TEXT;

-- After 0010, once. Existing credentials and sessions are untouched.
ALTER TABLE members ADD COLUMN pass_salt TEXT;
ALTER TABLE members ADD COLUMN pass_iters INTEGER;
ALTER TABLE members ADD COLUMN pass_verifier TEXT;
ALTER TABLE members ADD COLUMN pass_v INTEGER;
ALTER TABLE members ADD COLUMN pass_lookup TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS idx_member_pass_lookup ON members(pass_lookup);

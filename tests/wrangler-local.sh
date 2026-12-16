#!/bin/sh
# Local-only launcher. Use a previously installed Wrangler, never npx.
set -eu
cd "$(dirname "$0")/.."
bin=$(command -v wrangler)
mkdir -p .local
box=$(mktemp -d "$PWD/.local/wrangler-XXXXXX")
mkdir "$box/app"
cp worker.js "$box/app/"
cp wrangler.toml.example "$box/app/wrangler.toml"
cat tests/schema.sql tests/demo_reads.sql migrations/0007_reactions.sql migrations/0008_push.sql \
  migrations/0009_public.sql migrations/0010_member_family.sql migrations/0011_member_pass_kdf.sql migrations/0012_member_removed.sql migrations/0013_boards.sql > "$box/init.sql"
cd "$box/app"
export HOME="$box" TMPDIR="$box"
offline() {
  env -i HOME="$box" PATH="$PATH" TMPDIR="$box" CI=true \
    WRANGLER_HIDE_BANNER=true WRANGLER_SEND_METRICS=false WRANGLER_SEND_ERROR_REPORTS=false \
    CLOUDFLARE_CF_FETCH_ENABLED=false WRANGLER_NO_SKILLS_UPDATE_PROMPTS=true \
    "$bin" "$@"
}
offline d1 execute DB --local --file ../init.sql
offline dev --local --ip 127.0.0.1 --port 8787 --no-bundle --show-interactive-dev-session=false

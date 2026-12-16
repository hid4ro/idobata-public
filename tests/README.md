# Local checks

Run `npm test` at the project root. See [TESTING](../docs/TESTING.md) for prerequisites, individual suites and baselines.

## Server fragments

Use the [route map](../docs/MAP.md) to find the handler. [server-parts.json](../build/server-parts.json) lists the fragments in build order. Check syntax on the assembled Worker because `server/fetch.js` and `server/scheduled.js` share one export.

After a change, run `npm run build`, `npm run verify` and `npm test -- base http api security_verify`. Run `npm test` for the full suite.

## Page fragments

Use the [screen map](../docs/MAP.md#画面側と追加試験) to find a feature. [page-parts.json](../build/page-parts.json) lists the files under `src/css/`, `src/body/`, `src/page/` and `src/public/` in build order. Join each array without separators. The script is `page` → LF → [guides.js](../build/src/guides.js) → LF → `public`.

## Signed-out page and audits

The signed-out page uses [login.html](../build/src/login.html), [login.css](../build/src/login.css) and [login.js](../build/src/login.js). `anon_audit` checks the headers and bodies of unauthenticated responses against `tests/private-denylist.txt`, which lists the labels that only the owner's own board may show.

## Fictional data

`python3 tests/seed_demo.py .local/preview.sqlite` creates a fictional board in an empty SQLite file. Set DEMO_PASS for a local passphrase. Browser fixtures create their own disposable databases and credentials.

For the text audit use `python3 tests/audit_portfolio.py --docs`. It checks the project README, this file and docs for selected sensitive patterns.

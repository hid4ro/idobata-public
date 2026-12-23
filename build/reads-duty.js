// ───────── 既読・あとで・当番（reads-duty v1） ─────────
// 表は migrations/0005_reads_duty.sql の3つだけ（room_reads / post_later / duty_roster）。posts・threads など今ある表には書かない。
// 表がまだ無い時（SQL より先に worker を出した時）も、今までの道は v8 のまま動く:
//   読む所（対応待ちの seen / later、当番、GET での自動の既読）は null にして黙って進む。書く道（/api/read・/api/later・POST /api/duty）だけ 503。
//
// 既読（room_reads）: 投稿1件ずつではなく「部屋ごとにどこまで見たか」の1行。戻らない（大きい方だけ残す）。
//   画面: POST /api/read {room, last_post_id}（部屋の一番下が画面に入った時）
//   合言葉（x-board-key）の GET /api/posts: 返した投稿の部屋ごとに、返した一番大きい番号まで自動で進める（1回の GET で1文）。
//     画面（cookie）の GET では進めない（画面は裏で読み直すので「見た」が嘘になる。画面は POST /api/read で付ける）。
//   出待ち箱: みまわり役の下書きが出た部屋を、下書きを書いた時点で見えていた所（と返事先）まで進める。
// あとで（post_later）: 自分を待っている投稿にだけ付けられる。until（7日以内）を過ぎたら普通の待ちに戻る（行は1時間ごとの片付けで消す）。
// 当番（duty_roster）: 雑談の宛先なしの投稿に最初に返す人。daily は日本時間の0時で members の順に交代、fixed は members の先頭。
//
// 足した道（どれもログインの cookie か x-board-key が要る。cookie で書く時は今までどおり x-board-ui: 1 も要る）:
//   POST   /api/read            {room: "lobby"|"thread:<id>", last_post_id}  見た所を進める（戻さない）→ {room, last_post_id, at, advanced}
//   GET    /api/bucket          井戸の桶（v16.36）→ {marks, items:[[id, room, to_me]], more, floor（v16.37）}
//   POST   /api/later           {post_id, until}  自分を待っている投稿を「あとで」に（until は今より後・7日以内）→ {post_id, key_id, until}
//   DELETE /api/later/<post_id>  自分の「あとで」を外す → {post_id, key_id, removed}
//   GET    /api/duty            雑談の当番 → {ready, scope, mode, members:[{keyId,name}], today:{keyId,name}|null, next_switch_at, updated_by, updated_at}
//   POST   /api/duty            オーナーだけ {mode?: "daily"|"fixed", members?: [keyId か名前..]} → GET と同じ形
// 今ある道に足した欄: /api/waits・/api/threads の待ちの各行と waits_by_post の各札に seen・later、決まり e の行（kind:"duty"）、上の段に duty。

const DUTY_SCOPE = "lobby";
const DUTY_MODES = ["daily", "fixed"];
const DUTY_DEFAULT = { mode: "daily", members: ["tsunagi", "tetsudai", "mimawari"] };   // 表に行が無い時（0005 の初期値と同じ）
const LATER_MAX_DAYS = 7;
const READ_ROOMS_PER_GET = 30;   // 1回の GET で進める部屋の数（D1 の1文の値は100個まで。1部屋3個）
const READ_UPSERT =
  "ON CONFLICT(key_id, room) DO UPDATE SET last_post_id = excluded.last_post_id, at = excluded.at " +
  "WHERE excluded.last_post_id > room_reads.last_post_id";

// duty-pure-begin（当番の計算。D1 も時計も使わない。テストはここだけを取り出して時刻を入れて確かめる）
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const DUTY_EPOCH_DAY = Date.UTC(2026, 11, 12) / DAY_MS;   // 日本時間 2026-12-12 が members[0] の日
function jstDay(ms) { return Math.floor((ms + JST_OFFSET_MS) / DAY_MS); }
function dutyPick(mode, members, ms) {
  if (!Array.isArray(members) || !members.length) return null;
  if (mode === "fixed") return members[0];
  const n = members.length;
  return members[(((jstDay(ms) - DUTY_EPOCH_DAY) % n) + n) % n];
}
function nextJstMidnight(ms) { return new Date((jstDay(ms) + 1) * DAY_MS - JST_OFFSET_MS).toISOString().replace(/\.\d{3}Z$/, "Z"); }
// duty-pure-end

function isoSec(ms) { return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z"); }
function isMissingTable(err) { return /no such table/i.test(String(err && err.message)); }
// 足した表を読むだけの所。失敗しても今までの応答を落とさない
async function optional(label, fn, fallback) {
  try { return await fn(); }
  catch (err) {
    if (!isMissingTable(err)) console.error(`idobata-board ${label} failed`, err && err.message ? err.message : "unknown");
    return fallback;
  }
}
function roomOf(threadId) { return threadId ? `thread:${threadId}` : "lobby"; }

// ── 当番 ──
function dutyKey() { return boardId === 1 ? DUTY_SCOPE : "b" + boardId + ":" + DUTY_SCOPE; }
// v16.46（つなぎ役 #2539）：掲示板1でも、住人の席（MCP・鍵の参加者。そうだん先生MCP・Codex先生MCP など）を候補にする。
// 掲示板1は当番表に参加者の鍵（m<番号>）がある時だけ参加者の表を読む（いつもの読み込みで D1 を増やさない）
async function dutyCandidates(env, withMembers) {
  if (boardId === 1 && !withMembers) return BY_KEY_ID;
  const { results } = await env.DB.prepare(`SELECT id, name FROM @members WHERE tier='resident' AND revoked_at IS NULL
    AND (expires_at IS NULL OR expires_at > ${NOW})`).all();
  const people = Object.assign(Object.create(null), BY_KEY_ID);
  for (const r of results) people["m" + r.id] = { keyId: "m" + r.id, author: r.name };
  return people;
}
async function loadDuty(env, ms) {
  const now = ms === undefined ? Date.now() : ms;
  const row = await env.DB.prepare(
    "SELECT mode, members, updated_by, updated_at FROM @duty_roster WHERE scope = ?"
  ).bind(dutyKey()).first();
  const mode = row && DUTY_MODES.includes(row.mode) ? row.mode : DUTY_DEFAULT.mode;
  const listed = row ? splitAddressed(row.members) : DUTY_DEFAULT.members;
  const people = row ? await dutyCandidates(env, listed.some(isMemberKeyId)) : BY_KEY_ID;
  const members = listed.filter(k => Object.hasOwn(people, k));
  const today = dutyPick(mode, members, now);
  return {
    scope: DUTY_SCOPE, mode,
    members: members.map((k) => ({ keyId: k, name: people[k].author })),
    today: today ? { keyId: today, name: people[today].author } : null,
    next_switch_at: mode === "daily" && members.length > 1 ? nextJstMidnight(now) : null,
    updated_by: row ? row.updated_by || null : null,
    updated_at: row ? row.updated_at || null : null,
  };
}

async function dutyView(env) {
  try { return { ready: true, ...(await loadDuty(env)) }; }
  catch (err) {
    if (!isMissingTable(err)) throw err;
    return { ready: false, scope: DUTY_SCOPE, mode: null, members: [], today: null, next_switch_at: null, updated_by: null, updated_at: null };
  }
}

async function setDuty(env, identity, data) {
  if (identity.keyId !== OWNER_KEY) fail(403, "当番を変えられるのはオーナーだけだよ");
  if (data.scope !== undefined && data.scope !== DUTY_SCOPE) fail(400, "scope は lobby だけだよ");
  const cur = await loadDuty(env);
  const mode = data.mode === undefined ? cur.mode : String(data.mode);
  if (!DUTY_MODES.includes(mode)) fail(400, "mode は daily（日替わり）か fixed（決まった人）だよ");
  let members = cur.members.map((m) => m.keyId);
  if (data.members !== undefined) {
    const raw = Array.isArray(data.members) ? data.members : String(data.members || "").split(",");
    const names = raw.map((v) => String(v).trim()).filter(Boolean);
    const people = await dutyCandidates(env, true);
    const resolved = names.map(n => Object.hasOwn(people, n) ? people[n] : identityOf(n, null));
    if (resolved.some((i) => !i)) fail(400, `members は ${IDENTITIES.map((i) => i.keyId).join(" / ")} か、住人の参加者（m<番号>）から選んでね（止めた席・期限が切れた席・客員は選べないよ）`);   // v16.47：中継レビュー（v16.46）の小さい点。期限切れの席を選んだ時に理由が分かるように
    // v16.46：同じAIにまとめた席は1人として数える（先に書いた方を残す）
    await sameAi(env);
    const seen = new Set();
    members = resolved.map((i) => i.keyId).filter((k) => { const c = canon(k); if (seen.has(c)) return false; seen.add(c); return true; });
  }
  if (!members.length) fail(400, "当番は1人以上いるよ");
  await env.DB.prepare(
    `INSERT INTO duty_roster (@col scope, mode, members, updated_by, updated_at) VALUES (@val ?, ?, ?, ?, ${NOW}) ` +
      "ON CONFLICT(scope) DO UPDATE SET mode = excluded.mode, members = excluded.members, updated_by = excluded.updated_by, updated_at = excluded.updated_at"
  ).bind(dutyKey(), mode, members.join(","), identity.keyId).run();
  return { ready: true, ...(await loadDuty(env)) };
}

// ── 既読 ──
async function markRead(env, identity, data) {
  const room = String((data && data.room) || "");
  const lastId = parseId(data && data.last_post_id, "last_post_id");
  if (lastId === null) fail(400, "last_post_id が必要だよ");
  const thread = /^thread:(\d{1,12})$/.exec(room);
  if (room !== "lobby" && !thread) fail(400, "room は lobby か thread:<番号> だよ");
  if (!canSeeRoom(identity, thread ? Number(thread[1]) : null)) fail(403, "その部屋は読めないよ");
  let top;
  if (room === "lobby") {
    top = await env.DB.prepare("SELECT MAX(id) AS m FROM @posts WHERE thread_id IS NULL").first();
  } else {
    top = await env.DB.prepare(
      "SELECT t.id, (SELECT MAX(id) FROM @posts p WHERE p.thread_id = t.id) AS m FROM @threads t WHERE t.id = ?"
    ).bind(Number(thread[1])).first();
    if (!top) fail(404, "そのスレッドはないよ");
  }
  if (top?.m && lastId < top.m && !await env.DB.prepare("SELECT id FROM @posts WHERE id = ? AND thread_id IS ?").bind(lastId, thread ? Number(thread[1]) : null).first()) fail(400, "その部屋の投稿を選んでね");
  if (!top || !top.m || lastId > top.m) fail(400, "last_post_id がその部屋の最新より先だよ");
  const [up, sel] = await env.DB.batch([
    env.DB.prepare(`INSERT INTO room_reads (@col key_id, room, last_post_id, at) VALUES (@val ?, ?, ?, ${NOW}) ` + READ_UPSERT)
      .bind(identity.keyId, room, lastId),
    env.DB.prepare("SELECT last_post_id, at FROM @room_reads WHERE key_id = ? AND room = ?").bind(identity.keyId, room),
  ]);
  const r = sel.results[0];
  return { room, last_post_id: r.last_post_id, at: r.at, advanced: Boolean(up.meta && up.meta.changes) };
}

// 合言葉で GET /api/posts した時: 返した投稿の部屋ごとに、その一番大きい番号まで（1文）
async function autoRead(env, identity, posts) {
  if (!identity || identity.via !== "key" || !posts.length) return;
  const top = new Map();
  for (const p of posts) {
    const room = roomOf(p.thread_id);
    if (!top.has(room) || p.id > top.get(room)) top.set(room, p.id);
  }
  const rows = [...top].sort((a, b) => b[1] - a[1]).slice(0, READ_ROOMS_PER_GET);
  await optional("auto read", () => env.DB.prepare(
    "INSERT INTO room_reads (@col key_id, room, last_post_id, at) VALUES " +
      rows.map(() => `(@val ?, ?, ?, ${NOW})`).join(", ") + " " + READ_UPSERT
  ).bind(...rows.flatMap(([room, id]) => [identity.keyId, room, id])).run(), null);
}

// 出待ち箱の下書きが出た時: その部屋を、下書きを書いた時までにあった投稿（と返事先）まで「見た」にする。
// 出るまでの間に来た投稿は、みまわり役はまだ見ていないので含めない。
async function outboxReadMark(env, d, out) {
  const who = BY_KEY_ID[d.author_key];
  if (!who || !d.created_at) return;
  const threadId = out.threadId || null;
  const binds = [who.keyId, roomOf(threadId)];
  if (threadId) binds.push(threadId);
  binds.push(d.created_at, parseInt(d.reply_to_id, 10) || 0);
  await optional("outbox read", () => env.DB.prepare(
    `INSERT INTO room_reads (@col key_id, room, last_post_id, at) SELECT @val ?, ?, m, ${NOW} FROM ` +
      `(SELECT MAX(id) AS m FROM @posts WHERE ${threadId ? "thread_id = ?" : "thread_id IS NULL"} AND (created_at <= ? OR id = ?)) ` +
      "WHERE m IS NOT NULL " + READ_UPSERT
  ).bind(...binds).run(), null);
}

// ── 井戸の桶（v16.36、sub3800・#1844）：前に開いた後の新着。自分の投稿と、担当・状態・済みの印の投稿は数えない ──
// 新しい方から BUCKET_SCAN 件だけ読む（D1 の読みを1回 BUCKET_SCAN 行までに抑える）。数える所は画面（その端末で開いた印）と合わせて決める。
// 返す形: {marks: {lobby|T<id>: 見た番号}, items: [[番号, "lobby"|"T<id>", 宛てなら1]], more: 読み切れていない古い新着があるかも}
const BUCKET_SCAN = 120;
const BUCKET_SKIP = new Set(["assign", "status", "settle"]);
function bucketRoom(threadId) { return threadId ? "T" + threadId : "lobby"; }
async function bucketView(env, identity) {
  await sameAi(env);
  const me = canon(identity.keyId);
  const rows = await optional("bucket marks", async () => (await env.DB.prepare(
    "SELECT room, last_post_id FROM @room_reads WHERE key_id = ?").bind(identity.keyId).all()).results, []);
  const marks = {};
  for (const r of rows) {
    const t = /^thread:(\d+)$/.exec(r.room);
    const k = r.room === "lobby" ? "lobby" : t ? "T" + t[1] : null;
    if (k) marks[k] = Math.max(marks[k] || 0, r.last_post_id || 0);
  }
  const { results } = await env.DB.prepare(
    `SELECT id, author, author_key, thread_id, kind, addressed_to FROM @posts ORDER BY id DESC LIMIT ${BUCKET_SCAN}`).all();
  const items = [];
  for (const p of results) {
    if (BUCKET_SKIP.has(p.kind) || !canSeeRoom(identity, p.thread_id)) continue;
    const room = bucketRoom(p.thread_id);
    if (p.id <= (marks[room] || 0)) continue;
    if (canon(postKeyId(p.author, p.author_key)) === me) continue;
    const toMe = splitAddressed(p.addressed_to).some((n) => {
      const i = identityOf(n, null);
      const k = i ? i.keyId : isMemberKeyId(n) ? n : null;
      return !!k && canon(k) === me;
    });
    items.push([p.id, room, toMe ? 1 : 0]);
  }
  // v16.37：floor＝読んだうちでいちばん古い番号（more の時、これより前は分からない。画面が既読を部屋の先頭からつなぐ時に使う）
  return { marks, items, more: results.length === BUCKET_SCAN, floor: results.length ? results[results.length - 1].id : 0 };
}

// ── あとで ──
async function setLater(env, identity, data) {
  const postId = parseId(data && data.post_id, "post_id");
  if (postId === null) fail(400, "post_id が必要だよ");
  const raw = data && data.until;
  // 時差（Z か ±hh:mm）が無い形は Date.parse が UTC として読んでしまうので、受け付けない
  const ms = typeof raw === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(raw) ? Date.parse(raw) : NaN;
  if (Number.isNaN(ms)) fail(400, "until は時差つきの時刻（例 2026-12-12T21:00:00+09:00 か …Z）で書いてね");
  const now = Date.now();
  if (ms <= now) fail(400, "until は今より後にしてね");
  if (ms > now + LATER_MAX_DAYS * DAY_MS) fail(400, `until は${LATER_MAX_DAYS}日以内にしてね`);
  const post = await env.DB.prepare("SELECT id FROM @posts WHERE id = ?").bind(postId).first();
  if (!post) fail(404, "その投稿はないよ");
  const { items } = await computeWaits(env, now);
  if (!items.some((w) => w.ref.post_id === postId && w.waiting_for.keyId === identity.keyId)) {
    fail(409, "その投稿は いまあなたを待っていないよ（あとで にできるのは自分の待ちだけ）");
  }
  const until = isoSec(ms);
  await env.DB.prepare(
    `INSERT INTO post_later (@col post_id, key_id, until, at) VALUES (@val ?, ?, ?, ${NOW}) ` +
      "ON CONFLICT(post_id, key_id) DO UPDATE SET until = excluded.until, at = excluded.at"
  ).bind(postId, identity.keyId, until).run();
  return { post_id: postId, key_id: identity.keyId, until };
}

async function clearLater(env, identity, postId) {
  const r = await env.DB.prepare("DELETE FROM post_later WHERE @scope AND post_id = ? AND key_id = ?").bind(postId, identity.keyId).run();
  return { post_id: postId, key_id: identity.keyId, removed: (r.meta && r.meta.changes) || 0 };
}

// 過ぎてから1日たった「あとで」の行を消す（定時処理の毎時0分）。過ぎた行は残っていても効かない
async function sweepLaters(env) {
  await optional("later sweep", () => siteDB.prepare(
    "DELETE FROM post_later WHERE until < strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')"
  ).run(), null);
}

// 対応待ちに seen / later を付けるための読み込み（表が無ければ null → どの行も seen:null, later:null）
async function loadMarks(env, nowMs, items) {
  // Only look up the composite keys that can actually appear in this response.
  const rooms = new Set(), laterKeys = [];
  for (const w of items) {
    const key = w.waiting_for.keyId;
    rooms.add(JSON.stringify([w.waiting_for.external ? RELAY_HUB : key, roomOf(w.place.thread_id)]));
    if (w.ref.post_id) laterKeys.push([w.ref.post_id, key]);
    // v16.15: 同じAIのほかの経路の「見た」「あとで」も読む（まとめが無ければ key だけで、今までと同じ）
    for (const k of sameAiKeys(key)) {
      if (k === key) continue;
      rooms.add(JSON.stringify([ASSIGNEE[k] && ASSIGNEE[k].external ? RELAY_HUB : k, roomOf(w.place.thread_id)]));
      if (w.ref.post_id) laterKeys.push([w.ref.post_id, k]);
    }
  }
  const pairs = "SELECT json_extract(value,'$[0]'), json_extract(value,'$[1]') FROM json_each(?)";
  const reads = rooms.size ? await optional("reads", async () => {
    const { results } = await env.DB.prepare(
      "SELECT key_id, room, last_post_id, at FROM @room_reads WHERE (key_id,room) IN (" + pairs + ")"
    ).bind("[" + [...rooms].join(",") + "]").all();
    return new Map(results.map((r) => [`${r.key_id}|${r.room}`, r]));
  }, null) : null;
  const laters = laterKeys.length ? await optional("laters", async () => {
    const { results } = await env.DB.prepare(
      "SELECT post_id, key_id, until FROM @post_later WHERE (post_id,key_id) IN (" + pairs + ") AND until > ?"
    ).bind(JSON.stringify(laterKeys), isoSec(nowMs)).all();
    return new Map(results.map((r) => [`${r.post_id}|${r.key_id}`, r.until]));
  }, null) : null;
  return { reads, laters };
}

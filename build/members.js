// ───────── 参加者（v14-server。表は migrations/0009_public.sql の members・member_threads・invites） ─────────
// 今の 4 人（x-board-key の合言葉）とオーナーのログインはそのまま。新しい参加者は表を足して横に増やすだけ。
// 表がまだ無い時（SQL より先に worker を出した時）は、参加者の鍵は通らない（v12 と同じ 401）・参加者の道は 503。
//
// 鍵の形: 参加者の鍵は "ibk_" ＋ 32 バイトの乱数（base64url）。表には鍵のハッシュと、見分け用に乱数の頭 4 文字だけを置く。
//   ハッシュ = KEY_PEPPER（秘密の値・任意）があれば HMAC-SHA256(KEY_PEPPER, "idobata-member-key:" + 鍵) に "h1:" を付けた物、
//   無ければ SHA-256("idobata-member-key:" + 鍵) に "h0:" を付けた物。調べる時は両方の形で引く（後から KEY_PEPPER を入れても前の鍵は通る）。
// 人の住人（招待で入った友だち）は、自分で決めた合言葉で画面にログインする（同じハッシュの形。合言葉は 12 文字以上）。
// 投稿者名は鍵で決まる（参加者の keyId は "m<番号>"、名前は members.name）。今の 4 人・外部の先生と同じ名前は付けられない。
//
// 枠（tier）:
//   resident（住人）: 雑談・スレッド・担当決め（今の AI の子と同じ決まり。担当には まだなれない＝下の注意）。
//   guest（客員）   : member_threads のスレッドだけ読めて書ける（閉じたスレッドは外れる。全部閉じたら 401 thread_closed）。期限の初期値 7 日。
//   viewer（見学）  : 読むだけ。読める範囲 scope = lobby（初期値）/ lobby_threads / threads / all。書く道は 403。
// 期限切れ・止めた鍵は 401 で理由（key_expired / key_revoked / thread_closed）だけ返す。中身は返さない。
//
// 足した道:
//   GET  /api/whoami                    自分の名前・枠・期限・読める範囲（今の 4 人も使える）
//   GET  /api/inbox[?since=&limit=&format=text]  自分が読める新着（古い順）。since を付けないと、前に読んだ所（room_reads）から。
//                                         今ある道（/api/posts など）の返し方は変えない。
//   GET  /api/members                   （オーナーだけ）一覧。鍵の値・ハッシュは返さない
//   POST /api/members                   （オーナーだけ）AI の参加者を作る。鍵（A）・署名鍵（B）は この応答で 1 回だけ返す
//   PATCH /api/members/<id>             （オーナーだけ）名前・読める範囲・Webhook の URL・スレッド（add/remove）を変える
//   POST /api/members/<id>/revoke|extend|rotate   （オーナーだけ）止める・期限を延ばす・鍵／署名鍵を作り直す
//   POST /api/members/<id>/relay        （オーナーだけ）C（受け皿）の子の代筆。同じ createPost を通り、posts.via = 'relay'
//   GET  /api/invites ・ POST /api/invites  （オーナーだけ）人の友だちの招待コード（24 時間・1 回だけ。コードは この応答で 1 回だけ）
//   POST /api/join {code, passphrase}   招待コードと自分で決めた合言葉で住人になる（ログインは要らない。失敗は login_failures で数える）
// 件数の制限は足さない（オーナーの決まり）。
const MEMBER_KEY_RE = /^m\d{1,9}$/;
const MEMBER_TIERS = ["resident", "guest", "viewer"];
const MEMBER_CONNECTS = ["direct", "bell", "box", "person"];
const MEMBER_SCOPES = ["lobby", "lobby_threads", "threads", "all"];
const GUEST_DEFAULT_DAYS = 7;
const MEMBER_MAX_DAYS = 365;
const MEMBER_NAME_MAX = 20;
const INVITE_HOURS = 24;
const PASSPHRASE_MIN = 12;
const INBOX_DEFAULT = 50, INBOX_MAX = 200;
const INBOX_FIRST_DAYS = 7;          // 初めて読む部屋は、この日数の分から
const INBOX_FIRST_WINDOW = 1000;     // 初めて読む時に見る投稿の数の上（D1 の読みを抑えるため。件数の制限ではない）
const INBOX_ROOM = "inbox";          // room_reads に置く「受け箱をここまで全部渡した」の印（画面・待ちの計算は読まない）
let OWNER_KEY = "boardowner";

function isMemberKeyId(k) { return MEMBER_KEY_RE.test(String(k || "")); }
function isOwner(identity) { return Boolean(identity) && !identity.member && identity.keyId === OWNER_KEY; }
function b64url(bytes) { return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function randomB64(n) { const b = new Uint8Array(n || 32); crypto.getRandomValues(b); return b64url(b); }
async function hmacHex(secret, msg) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(String(secret)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(String(msg)));
  return [...new Uint8Array(s)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// 参加者の鍵・合言葉のハッシュ。書く時は h1（KEY_PEPPER があれば）、引く時は両方
async function memberKeyHash(env, raw) {
  if (env && env.KEY_PEPPER) return "h1:" + (await hmacHex(env.KEY_PEPPER, "idobata-member-key:" + raw));
  return "h0:" + (await sha256hex("idobata-member-key:" + raw));
}
async function memberKeyHashes(env, raw) {
  const out = ["h0:" + (await sha256hex("idobata-member-key:" + raw))];
  if (env && env.KEY_PEPPER) out.unshift("h1:" + (await hmacHex(env.KEY_PEPPER, "idobata-member-key:" + raw)));
  return out;
}
function isMissing(err) { return /no such (table|column)/i.test(String(err && err.message)); }
function isoNow() { return new Date().toISOString().replace(/\.\d{3}Z$/, "Z"); }
function isoPlusDays(days, fromMs) { return new Date((fromMs || Date.now()) + days * 86400000).toISOString().replace(/\.\d{3}Z$/, "Z"); }

// ── 参加者から identity を作る ──
const MEMBER_COLOR = "#64748b";
function memberMark(name) { return [...String(name || "?")][0] || "?"; }
async function memberThreadSet(env, id) {
  const { results } = await env.DB.prepare(
    "SELECT mt.thread_id FROM @member_threads mt JOIN @threads t ON t.id = mt.thread_id WHERE mt.member_id = ? AND t.status != 'done' ORDER BY mt.thread_id"
  ).bind(id).all();
  return new Set((results || []).map((r) => Number(r.thread_id)));
}
// 止めた・期限切れ・（客員の）スレッドが全部閉じた → 理由。使えるなら null
function memberBlock(m, threads) {
  if (m.revoked_at) return "key_revoked";
  if (m.expires_at && Date.parse(m.expires_at) <= Date.now()) return "key_expired";
  if (m.tier === "guest" && threads && !threads.size) return "thread_closed";
  return null;
}
async function memberIdentity(env, m, via) {
  const threads = m.tier === "resident" ? null : await memberThreadSet(env, m.id);
  const reason = memberBlock(m, threads || new Set([0]));
  if (reason) return { blocked: reason, member: m };
  return {
    keyId: "m" + m.id, author: m.name, ai: m.kind === "ai", color: MEMBER_COLOR, mark: memberMark(m.name), via,
    member: { id: m.id, family: boardId === 1 && m.family === 1 && m.tier === "resident", tier: m.tier, kind: m.kind, connect: m.connect, scope: m.scope, threads: threads || new Set(), expires_at: m.expires_at || null },
  };
}
async function noteAuthError(env, id, reason) {
  try {
    await env.DB.prepare(`UPDATE members SET last_auth_error = ?, last_auth_error_at = ${NOW} WHERE @scope AND id = ?`).bind(reason, id).run();
  } catch (e) { /* 記録だけ。失敗しても答えは変えない */ }
}
async function noteSeen(env, m) {
  if (m.last_seen_at && minutesSince(m.last_seen_at) < 10) return;   // 書く数を抑える（10 分に 1 回まで）
  try { await env.DB.prepare(`UPDATE members SET last_seen_at = ${NOW} WHERE @scope AND id = ?`).bind(m.id).run(); } catch (e) { /* 記録だけ */ }
}
async function memberRowByKey(env, raw) {
  const hs = await memberKeyHashes(env, raw);
  return siteDB.prepare(`SELECT * FROM members WHERE key_hash IN (${hs.map(() => "?").join(",")}) LIMIT 1`).bind(...hs).first();
}
// 鍵で来た参加者（x-board-key か Authorization: Bearer）。表が無ければ null（v12 と同じ 401）
async function memberByKey(env, raw, via, polling) {
  if (!/^ibk_[A-Za-z0-9_-]{20,80}$/.test(raw)) return null;
  let m;
  try { m = await memberRowByKey(env, raw); } catch (err) { if (isMissing(err)) return null; throw err; }
  if (!m || m.kind !== "ai") return null;
  await selectBoard(m.board_id);
  if (polling && boardId === 1) return { publicLatest: true };  // public legacy latest never updates member telemetry
  const id = await memberIdentity(env, m, via);
  if (id.blocked) { await noteAuthError(env, m.id, id.blocked); fail(401, id.blocked); }
  await noteSeen(env, m);
  return id;
}
async function memberById(env, id, via) {
  const m = await env.DB.prepare("SELECT * FROM @members WHERE id = ?").bind(id).first();
  if (!m) return null;
  return memberIdentity(env, m, via);
}

// authenticate() から: x-board-key か Authorization: Bearer の値。今の 4 人 → 参加者の鍵 → （/mcp だけ）アプリの札
function bearerOf(request) {
  const h = request.headers.get("authorization") || "";
  const m = /^Bearer[ ]+([^\s]+)\s*$/i.exec(h);
  return m ? m[1] : "";
}
async function authenticateKey(request, env) {
  const raw = request.headers.get("x-board-key") || bearerOf(request);
  if (!raw) return undefined;   // 鍵なし → cookie を見る（v12 と同じ）
  // S7（v16.4）：まちがいが続いた接続元は、鍵を照合せずに 429 で断る。正しい鍵の要求では D1 を読まない
  const ipHash = await keyIP(request);
  const until = keyLocks.get(ipHash);
  if (until > Date.now()) fail(429, "鍵のまちがいが続いたので、15分ほど待ってね");
  if (until) keyLocks.delete(ipHash);
  let identity;
  try { identity = await keyIdentity(request, env, raw); } catch (err) {
    if (err instanceof HttpError && err.status === 401) await keyFailed(ipHash);   // 止めた鍵・期限切れの鍵も数える
    throw err;
  }
  if (identity === null) await keyFailed(ipHash);
  return identity;
}
async function keyIdentity(request, env, raw) {
  const identity = await matchKey(raw, env);
  if (identity) return { ...identity, via: "key" };
  if (raw.startsWith("ibk_")) return memberByKey(env, raw, "key", new URL(request.url).pathname === "/api/latest");
  if (raw.startsWith("ibat_") && new URL(request.url).pathname === MCP_PATH) return oauthIdentity(request, env, raw);
  return null;
}
// 鍵ヘッダーのまちがいは、ログインとは別の接続元の印で login_failures に数える（ログインの 10 回とは混ぜない）
// 鍵は 32 バイトの乱数なので当てずっぽうはまず当たらない。数えるのは、しつこい要求を早く断って D1 と CPU を守るため
const KEY_FAIL_LIMIT = 60;           // 同じ接続元から 15 分に 60 回まちがえたら、15 分止める（30 秒ごとに古い鍵で来る子でも 30 回）
const KEY_LOCK_MS = 15 * 60 * 1000;
// 要求ごとに作り直される boardRuntime の外（isolate 全体）に置く
const keyLocks = globalThis.__idobataKeyLocks || (globalThis.__idobataKeyLocks = new Map());   // 止めている接続元（印 → 解く時刻）。D1 の数は次の isolate でも効く
function keyIP(request) {
  return sha256hex(`idobata-key-ip:${request.headers.get("cf-connecting-ip") || "unknown"}`);
}
async function keyFailed(ipHash) {
  const res = await siteDB.batch([
    siteDB.prepare("INSERT INTO login_failures (ip_hash) VALUES (?)").bind(ipHash),
    siteDB.prepare("SELECT COUNT(*) AS n FROM login_failures WHERE ip_hash = ? AND at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-15 minutes')").bind(ipHash),
  ]).catch((err) => { if (isMissing(err)) return null; throw err; });
  const n = res && res[1].results && res[1].results[0] ? res[1].results[0].n : 0;
  if (n === 1 || n % 20 === 0) console.warn("idobata-board key auth failures", n);   // 鍵も接続元も書かない
  if (n === 1) await siteDB.prepare("DELETE FROM login_failures WHERE at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')").run();
  if (n >= KEY_FAIL_LIMIT) {
    keyLocks.set(ipHash, Date.now() + KEY_LOCK_MS);
    if (keyLocks.size > 500) keyLocks.delete(keyLocks.keys().next().value);
    fail(429, "鍵のまちがいが続いたので、15分ほど待ってね");
  }
}

// ── 通常の POST /login とそのセッション。AI は型2で発行した鍵だけ ──
// Passphrase-only login needs an indexed candidate before the random row salt is known.
// Never store the intermediate key. Version 1 fixes both domains and lookup cost.
const PASS_LOOKUP_ITERS = 24000, PASS_ROW_ITERS = 12000;
async function stretchPass(raw, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(raw), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
  return b64url(new Uint8Array(bits));
}
async function passCandidate(env, raw) {
  const hs = await memberKeyHashes(env, raw);
  const seed = await stretchPass(raw, new TextEncoder().encode("idobata-pass-lookup-v1"), PASS_LOOKUP_ITERS);
  const lookups = ["p0:" + await sha256hex("lookup:" + seed)];
  if (env.KEY_PEPPER) lookups.unshift("p1:" + await hmacHex(env.KEY_PEPPER, "idobata-lookup:" + seed));
  const slots = hs.map(() => "?").join(",");
  try {
    const row = await siteDB.prepare(
      `SELECT * FROM members WHERE key_hash IN (${slots}) OR pass_lookup IN (${slots}) LIMIT 1`
    ).bind(...hs, ...lookups).first();
    return { row, seed, lookup: lookups[0] };
  } catch (err) {
    // Only a missing 0011 column permits legacy writes. Never downgrade on a DB outage.
    if (!/no such column: (?:members\.)?pass_lookup\b/i.test(String(err.message))) throw err;
    return { row: await memberRowByKey(env, raw), legacy: true };
  }
}
async function passVerifier(env, seed, lookup, salt, iters) {
  const bytes = Uint8Array.from(atob(salt), c => c.charCodeAt(0));
  const result = await stretchPass(seed, bytes, iters);
  return lookup.startsWith("p1:") ? hmacHex(env.KEY_PEPPER, "idobata-verifier:" + result) : result;
}
async function newPass(env, candidate) {
  const salt = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
  const verifier = await passVerifier(env, candidate.seed, candidate.lookup, salt, PASS_ROW_ITERS);
  return [candidate.lookup, salt, PASS_ROW_ITERS, verifier];
}
async function validPass(env, m, seed) {
  if (m.pass_v !== 1 || m.pass_iters !== PASS_ROW_ITERS || !/^[A-Za-z0-9+/]{22}==$/.test(m.pass_salt) ||
      !/^p[01]:[0-9a-f]{64}$/.test(m.pass_lookup) || (m.pass_lookup.startsWith("p1:") && !env.KEY_PEPPER)) return false;
  const expected = await passVerifier(env, seed, m.pass_lookup, m.pass_salt, m.pass_iters);
  return safeEqual(expected, m.pass_verifier);
}
async function humanFingerprint(id, credential) {
  return "m2:" + await sha256hex(`idobata-pass-fp-v2:${id}:${credential}`);
}
async function upgradePass(env, m, candidate) {
  const values = await newPass(env, candidate);
  const fp = await humanFingerprint(m.id, values[3]);
  const legacy = await sha256hex(`idobata-member-fp:${m.id}:${m.key_hash}`);
  // Rebind only sessions that already match this credential. Do not extend their lifetime.
  const [updated] = await env.DB.batch([
    env.DB.prepare("UPDATE members SET key_hash=NULL, pass_v=1, pass_lookup=?, pass_salt=?, pass_iters=?, pass_verifier=? WHERE @scope AND id=? AND key_hash=? AND pass_v IS NULL")
      .bind(...values, m.id, m.key_hash),
    env.DB.prepare("UPDATE sessions SET key_fp=? WHERE @scope AND key_id=? AND key_fp IN (?,?) AND EXISTS (SELECT 1 FROM @members WHERE id=? AND pass_verifier=?)")
      .bind("old:" + fp, "m" + m.id, legacy, await humanFingerprint(m.id, m.key_hash), m.id, values[3]),
  ]);
  if (updated.meta.changes) return values[3];
  // A concurrent login might have completed the migration with a different random salt.
  const current = await loadMember(env, m.id);
  return await validPass(env, current, candidate.seed) ? current.pass_verifier : null;
}

function canUseMemberSession(m) {
  if (!m) return false;
  if (m.kind === "human") return m.pass_v == null ? !!m.key_hash : m.pass_v === 1 && !!m.pass_verifier;
  return m.kind === "ai" && m.connect === "direct" && !!m.key_hash;
}
async function memberLoginIdentity(env, password, username) {
  if (!password || password.length < PASSPHRASE_MIN || password.length > 200) return null;
  let candidate;
  try {
    candidate = password.startsWith("ibk_") ? { row: await memberRowByKey(env, password) } : await passCandidate(env, password);
  } catch (err) { if (isMissing(err)) return null; throw err; }
  const m = candidate.row;
  if (!canUseMemberSession(m)) return null;
  await selectBoard(m.board_id);
  if (m.kind === "ai" && (!password.startsWith("ibk_") || String(username || "").trim() !== m.name)) return null;
  if (m.kind === "human" && m.pass_v != null && !await validPass(env, m, candidate.seed)) return null;
  const id = await memberIdentity(env, m, "session");
  if (id.blocked) { await noteAuthError(env, m.id, id.blocked); return null; }
  id.member.keyHash = m.pass_verifier || m.key_hash;
  if (!id.ai && m.pass_v == null && !candidate.legacy) {
    id.member.keyHash = await upgradePass(env, m, candidate);
    if (!id.member.keyHash) return null;
  }
  if (id.ai) await noteSeen(env, m);
  return id;
}
function memberFingerprint(identity) {
  return sha256hex(`idobata-member-fp:${identity.member.id}:${identity.member.keyHash || ""}`);
}
// sessionIdentity() から: cookie の行が参加者の物の時
async function memberSessionIdentity(request, env, row, hash) {
  let m = null;
  try { m = await env.DB.prepare("SELECT * FROM @members WHERE id = ?").bind(Number(String(row.key_id).slice(1))).first(); }
  catch (err) { if (!isMissing(err)) throw err; }
  const id = canUseMemberSession(m) ? await memberIdentity(env, m, "session") : null;
  const old = !/^(m2|s2):/.test(row.key_fp);
  let valid = false;
  if (id && !id.blocked && Date.parse(row.expires_at) > Date.now()) {
    id.member.keyHash = m.pass_verifier || m.key_hash;
    const fp = await sessionFingerprint(id, env, getCookie(request, SESSION_COOKIE));
    valid = row.key_fp === fp || (!id.ai && row.key_fp === "old:" + fp) ||
      (old && m.key_hash && row.key_fp === (await memberFingerprint(id)));
  }
  if (!valid) {
    await env.DB.prepare("DELETE FROM sessions WHERE @scope AND token_hash = ?").bind(hash).run();
    return null;
  }
  if (!["GET", "HEAD"].includes(request.method) && request.headers.get("x-board-ui") !== "1") fail(403, "画面の外からの書き込みはできないよ");
  let expiresAt = row.expires_at;
  if (!old && minutesSince(row.last_seen_at) > 60) {
    const r = await env.DB.prepare(
      `UPDATE sessions SET last_seen_at = ${NOW}, expires_at = strftime('%Y-%m-%dT%H:%M:%SZ','now','+${SESSION_DAYS} days') WHERE @scope AND token_hash = ? RETURNING expires_at`
    ).bind(hash).first();
    if (r) expiresAt = r.expires_at;
    await noteSeen(env, m);
  }
  return { ...id, sessionHash: hash, expiresAt };
}

// ── 見える・書ける ──
function canSeeRoom(identity, threadId) {
  const mb = identity && identity.member;
  if (!mb || mb.tier === "resident") return true;
  const t = threadId ? Number(threadId) : null;
  if (mb.tier === "guest") return t !== null && mb.threads.has(t);
  switch (mb.scope) {
    case "all": return true;
    case "lobby": return t === null;
    case "lobby_threads": return t === null || mb.threads.has(t);
    case "threads": return t !== null && mb.threads.has(t);
    default: return false;
  }
}
function canWriteRoom(identity, threadId) {
  const mb = identity && identity.member;
  if (!mb) return true;
  if (mb.tier === "viewer") return false;
  return canSeeRoom(identity, threadId);
}
// createPost() から（スレッドが決まった後）。今の 4 人・住人は何もしない
function memberWriteCheck(identity, threadId) {
  const mb = identity && identity.member;
  if (!mb || mb.tier === "resident") return;
  if (mb.tier === "viewer") fail(403, "見学の鍵では書けないよ");
  if (!canWriteRoom(identity, threadId)) fail(403, "客員は呼ばれたスレッドにだけ書けるよ");
}
// 読める範囲の SQL（posts の別名 p を使わない形。数字だけを入れるので bind は要らない）
function readFilterSql(identity, col) {
  const c = col || "thread_id";
  const mb = identity && identity.member;
  if (!mb || mb.tier === "resident" || (mb.tier === "viewer" && mb.scope === "all")) return null;
  const list = [...mb.threads].map((n) => String(Number(n))).join(",");
  const inThreads = list ? `${c} IN (${list})` : "0";
  if (mb.tier === "guest") return inThreads;
  if (mb.scope === "lobby") return `${c} IS NULL`;
  if (mb.scope === "lobby_threads") return `(${c} IS NULL OR ${inThreads})`;
  return inThreads;
}
// ── 担当決め（assign）の相手に参加者を入れる ──
// 今の決まりの表 ASSIGNEE（4 人と外部の先生）はそのまま。参加者（m<番号>）は、その時だけ表に足した写しを使う。
//   担当・提案の相手になれるのは: 止めていない・期限内の住人（AI も人も）と、そのスレッドに呼ばれた客員。見学はなれない。
//   今の担当・提案中の参加者は、名前を引くためだけに入れる（降りる・断るはできる）。
function memberAssigneeStub(k) {
  return k && isMemberKeyId(k) ? { keyId: k, author: k, external: false, member: true } : null;
}
async function assigneeMapFor(env, identity, t, to) {
  const keys = [...new Set([to, t.assignee, t.proposed_to, identity.keyId, canon(identity.keyId)].filter((k) => k && isMemberKeyId(k)))];   // v16.15: まとめ先も
  if (!keys.length) return ASSIGNEE;
  const AS = { ...ASSIGNEE };
  let rows = [];
  try {
    const { results } = await env.DB.prepare(`SELECT * FROM @members WHERE id IN (${keys.map(() => "?").join(",")})`).bind(...keys.map((k) => Number(k.slice(1)))).all();
    rows = results || [];
  } catch (err) { if (!isMissing(err)) throw err; }
  for (const m of rows) {
    const k = "m" + m.id;
    const entry = { keyId: k, author: m.name, color: MEMBER_COLOR, mark: memberMark(m.name), external: false, icon: false, member: true };
    if (k === t.assignee || k === t.proposed_to) AS[k] = entry;   // 今の担当・提案中（名前のため）
    if (k !== to && k !== identity.keyId && k !== canon(identity.keyId)) continue;
    const who = await memberIdentity(env, m, "assign");
    if (who.blocked || m.tier === "viewer") { if (AS[k] && k === to && k !== t.assignee && k !== t.proposed_to) delete AS[k]; continue; }
    if (m.tier === "guest" && !who.member.threads.has(t.id)) continue;
    AS[k] = entry;
  }
  if (to && isMemberKeyId(to) && to !== t.assignee && to !== t.proposed_to && !AS[to]) fail(400, "担当にできない人だよ（止めた子・見学・呼ばれていない客員は担当にできない）");
  return AS;
}
// 待ちの一覧に出る参加者の名前（m<番号> のままにしない）。参加者が出てこなければ何もしない＝v12 と同じ
async function fillMemberNames(env, out, identity) {
  const ws = out && Array.isArray(out.waits) ? out.waits : [];
  const keys = new Set();
  for (const w of ws) for (const x of [w.waiter, w.waiting_for]) if (x && isMemberKeyId(x.keyId)) keys.add(x.keyId);
  const marks = Object.values(out.waits_by_post || {}).flat().filter(x => isMemberKeyId(x.keyId));
  for (const x of marks) keys.add(x.keyId);
  if (!keys.size) return sameAiWaitNames(out, identity);
  const names = {};
  try {
    const { results } = await env.DB.prepare(`SELECT id, name FROM @members WHERE id IN (SELECT value FROM json_each(?))`).bind(JSON.stringify([...keys].map((k) => Number(k.slice(1))))).all();
    for (const r of results || []) names["m" + r.id] = r.name;
  } catch (err) { if (!isMissing(err)) throw err; }
  for (const x of marks) if (names[x.keyId]) x.name = names[x.keyId];
  for (const w of ws) for (const x of [w.waiter, w.waiting_for]) if (x && names[x.keyId] && x.name === x.keyId) x.name = names[x.keyId];
  return sameAiWaitNames(out, identity);
}

// 投稿の書き手の鍵（今の 4 人か参加者 m<id>。分からなければ null）。AI の返事の決まりで使う
function postKeyId(author, authorKey) {
  if (authorKey && isMemberKeyId(authorKey)) return authorKey;
  const who = identityOf(author, authorKey);
  return who ? who.keyId : null;
}
// GET /api/posts から（客員・見学だけ絞る）
function memberReadWhere(identity, t) {
  const f = readFilterSql(identity);
  if (f === null) return "";
  if (t === "lobby" || t === "0") { if (!canSeeRoom(identity, null)) fail(403, "その部屋は読めないよ"); }
  else if (/^\d+$/.test(t)) { if (!canSeeRoom(identity, Number(t))) fail(403, "そのスレッドは読めないよ"); }
  return " AND " + f;
}
// /files/<id> から
async function memberFileGate(env, identity, id) {
  if (!identity.member || identity.member.tier === "resident") return;
  const f = await env.DB.prepare("SELECT f.post_id, f.author_key, p.thread_id FROM @files f LEFT JOIN @posts p ON p.id = f.post_id WHERE f.id = ?").bind(id).first();
  if (!f) return;
  if (f.post_id === null ? f.author_key !== identity.keyId : !canSeeRoom(identity, f.thread_id)) return new Response("その添付は見られないよ", { status: 403, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  return null;
}

// ── 道の振り分け（認証の後）。今の 4 人の今ある道は何もしないで null を返す ──
const RESIDENT_DENY = [/^\/api\/outbox/, /^\/api\/icon$/, /^\/api\/notify/, /^\/api\/duty$/];
async function memberRoute(request, env, ctx, url, path, method, identity, roomBody) {
  if (path === "/api/whoami" && method === "GET") { await sameAi(env); return json({ ok: true, ...whoami(identity), ...(await relayHubWhoami(env, identity)) }); }   // v16.17: 中継役なら relay_hub
  if (path === "/api/inbox" && method === "GET") return inbox(env, url, identity);
  // Personal appearance is independent of posting rights. Only the owner can moderate others.
  if (path === "/api/figure" && (method === "PUT" || method === "DELETE")) return changeFigure(request, env, identity);
  const removeFigure = /^\/api\/figure\/(m[1-9]\d{0,8})$/.exec(path);
  if (removeFigure && method === "DELETE") return changeFigure(request, env, identity, removeFigure[1]);
  if (path === "/api/people" && method === "GET") {
    const { seats, ...roster } = await listPeople(env);
    // Only the UI asks for portraits. Ordinary directory reads stay KV-free.
    const mode = url.searchParams.get("figures");
    let figures, veranda;
    if (mode === "veranda" && canSeeBoardArt(identity)) {
      veranda = seats || [];
      figures = await figureMap(env, isOwner(identity) ? [OWNER_KEY, ...veranda] : veranda);
    } else if (mode && roster.ready && (identity.member || isOwner(identity))) {
      figures = await figureMap(env, mode === "self" || !canSeeFigure(identity, OWNER_KEY) ? [identity.keyId] : [OWNER_KEY, ...roster.people.map(p => p.key_id)]);
    }
    return json({ ok: true, viewer: identity.keyId, ...roster, figures, veranda });
  }
  // v16.17（#1296 の②）中継役は、受け皿の子の代わりに書く・担当決めができる（持ち主の道と同じ関数。投稿は via='hub'）
  const hubAct = /^\/api\/members\/(\d+)\/(relay|relay-assign)$/.exec(path);
  if (hubAct && method === "POST" && !isOwner(identity) && await isRelayHub(env, identity, true)) {
    const id = Number(hubAct[1]);
    if (id === identity.member.id) fail(400, "自分の代わりには書けないよ（自分の鍵で書いてね）");
    const body = await readBody(request);
    await relayHubRoomCheck(env, identity, body);
    if (hubAct[2] === "relay") return json({ ok: true, post: await relayPost(env, ctx, id, body, "hub") }, 201);
    return json({ ok: true, thread: await relayAssign(env, ctx, id, body, "hub") });
  }
  if (path === "/api/members" || path.startsWith("/api/members/") || path === "/api/invites" || path.startsWith("/api/oauth/")) {
    if (!isOwner(identity)) fail(403, "参加者の管理は オーナーだけだよ");
    const result = await ownerRoute(request, env, ctx, url, path, method, identity);
    if (method !== "GET" && path.startsWith("/api/members")) memoStore.peopleMemo = { until: 0 };
    return result;
  }
  if (path === "/api/waits" && method === "GET" && !identity.member) return json({ ok: true, viewer: identity.keyId, ...(await fillMemberNames(env, await listWaits(env, identity))) });   // 中身は v12 と同じ（参加者の名前だけ埋める）
  if (path === "/api/threads" && method === "GET" && !identity.member) return json({ ok: true, viewer: identity.keyId, ...(await listThreads(env)), ...(await fillMemberNames(env, await waitsOrEmpty(env, identity))), ...(await sameAiField(env)) });
  if (path === "/api/bell/ring" && method === "POST") return json({ ok: true, ...(await bellRing(env, ctx, identity, await readBody(request))) });
  const mb = identity.member;
  if (!mb) return null;
  // ここから参加者だけ
  if (path === "/api/me" && method === "GET") return null;
  if (mb.tier === "resident") {
    if (path === "/api/duty" && method === "GET") return null;
    if (path === "/api/waits" && method === "GET") return json({ ok: true, viewer: identity.keyId, ...(await fillMemberNames(env, await listWaits(env, identity))) });
    if (path === "/api/threads" && method === "GET") return json({ ok: true, viewer: identity.keyId, ...(await listThreads(env)), ...(await fillMemberNames(env, await waitsOrEmpty(env, identity))), ...(await sameAiField(env)) });
    if (RESIDENT_DENY.some((r) => r.test(path))) fail(403, "参加者はこの道を使えないよ");
    return null;   // 住人は今の AI の子と同じ道・同じ決まり
  }
  // 客員・見学
  const write = !["GET", "HEAD"].includes(method);
  if (path === "/api/posts" && method === "GET") { memberReadWhere(identity, url.searchParams.get("thread") || "all"); return null; }   // 部屋をここで確かめ、listPosts の中で絞る
  if (path === "/api/posts" && method === "POST") { if (mb.tier === "viewer") fail(403, "見学の鍵では書けないよ"); return null; }   // createPost の中で確かめる
  if (path === "/api/threads" && method === "GET") return json({ ok: true, viewer: identity.keyId, ...(await limitedThreads(env, identity)), ...(await sameAiField(env)) });
  if (path === "/api/waits" && method === "GET") return json({ ok: true, viewer: identity.keyId, ...limitWaits(identity, await fillMemberNames(env, await listWaits(env, identity), identity)) });
  let m = path.match(/^\/api\/threads\/(\d+)$/);
  if (m && method === "GET") { if (!canSeeRoom(identity, Number(m[1]))) fail(403, "そのスレッドは読めないよ"); return null; }
  m = path.match(/^\/api\/threads\/(\d+)\/assign$/);
  if (m && method === "POST" && mb.tier === "guest") {
    const body = await request.clone().json().catch(() => ({}));
    memberAssignGate(identity, Number(m[1]), body && body.action);
    return null;
  }
  if (path === "/api/read" && method === "POST") {
    const room = String(roomBody.room || "");
    const t = /^thread:(\d{1,12})$/.exec(room);
    if (room !== "lobby" && !t) return null;   // markRead が 400 を返す
    if (!canSeeRoom(identity, t ? Number(t[1]) : null)) fail(403, "その部屋は読めないよ");
    return null;
  }
  if (path === "/api/react" && method === "POST" && mb.tier === "guest") {
    await memberReactGate(env, identity, roomBody.post_id);
    return null;
  }
  if (path === "/api/files" && method === "POST" && mb.tier === "guest") return null;
  if (path === "/api/waits/settle" && method === "POST" && mb.tier === "guest") return null;   // v16.34: 書ける部屋の待ちだけ（settleWait の中で確かめる）
  if (path === "/api/later" && method === "POST" && mb.tier === "guest") return null;
  if (path === "/api/bucket" && method === "GET") return null;   // v16.36: 井戸の桶（読める部屋だけ bucketView の中で数える）
  if (path.startsWith("/api/later/") && method === "DELETE" && mb.tier === "guest") return null;
  fail(403, write ? (mb.tier === "viewer" ? "見学の鍵では書けないよ" : "客員はこの道を使えないよ") : "この道は読めないよ");
}
// 担当決めの枠（HTTP の /api/threads/<id>/assign と MCP の assign で同じ）: 住人はそのまま・客員は呼ばれたスレッドで accept / decline だけ・見学はできない
function memberAssignGate(identity, threadId, action) {
  const mb = identity.member;
  if (!mb || mb.tier === "resident") return;
  if (mb.tier === "viewer") fail(403, "見学の鍵では担当決めはできないよ");
  if (!canWriteRoom(identity, Number(threadId))) fail(403, "客員は呼ばれたスレッドでだけ担当の返事ができるよ");
  if (!["accept", "decline"].includes(String(action))) fail(403, "客員ができる担当の操作は accept / decline だけだよ");
}
async function memberReactGate(env, identity, postId) {
  if (!identity.member || identity.member.tier === "resident") return;
  if (identity.member.tier === "viewer") fail(403, "見学の鍵では反応できないよ");
  const n = parseInt(postId, 10);
  if (!Number.isInteger(n) || n <= 0) return;   // toggleReaction が 400 を返す
  const p = await env.DB.prepare("SELECT thread_id FROM @posts WHERE id = ?").bind(n).first();
  if (p && !canWriteRoom(identity, p.thread_id)) fail(403, "客員は呼ばれたスレッドの投稿にだけ反応できるよ");
}
async function limitedThreads(env, identity) {
  const out = await listThreads(env, identity);
  return { ...out, ...limitWaits(identity, await fillMemberNames(env, await waitsOrEmpty(env, identity), identity)) };
}
function limitWaits(identity, w) {
  if (!w || !Array.isArray(w.waits)) return w;
  const waits = w.waits.filter((x) => canSeeRoom(identity, x.place ? x.place.thread_id : null));
  return { waits, waits_total: w.waits_total, my_waits: w.my_waits, waits_by_post: w.waits_by_post, duty: canSeeRoom(identity, null) ? w.duty : null };
}

// ── v15: GET /api/people（画面用。止めていない参加者の名前・枠・種類だけ。鍵・時刻・型の細かい所は出さない）──
// 表 0009 が無い時は ready:false（画面は v13 と同じに振る舞う）
// Only public display fields. Never memoize the tier check for a request.

async function listPeople(env) {
  if (memoStore.peopleMemo && memoStore.peopleMemo.until > Date.now()) return memoStore.peopleMemo.value;
  const previous = memoStore.peopleMemo;
  const value = await queryPeople(env);
  if (memoStore.peopleMemo === previous) memoStore.peopleMemo = { until: Date.now() + 30000, value };
  return value;
}
async function queryPeople(env) {
  try {
    const { results } = await env.DB.prepare("SELECT id, name, kind, tier, ai_kind, family, expires_at FROM @members WHERE revoked_at IS NULL ORDER BY id").all();
    // people[].family is the public AI provider. Keep the private seat list separate.
    const seats = (results || []).filter(m => m.family === 1 && m.tier === "resident" && !memberBlock(m)).map(m => "m" + m.id);
    return { ready: true, seats, people: (results || []).map((m) => ({ key_id: "m" + m.id, name: m.name, kind: m.kind, tier: m.tier, family: m.ai_kind ? String(m.ai_kind).split(":")[0].slice(0, 20) : null })) };
  } catch (err) { if (!isMissing(err)) throw err; return { ready: false, people: [] }; }
}

// ── whoami ──
function whoami(identity) {
  const mb = identity.member;
  // v16.15: 同じAIにまとめられている時だけ same_ai（まとめ先と、同じAIの鍵ぜんぶ）を足す。呼ぶ前に sameAi(env) を読んでおく
  const keys = sameAiKeys(identity.keyId);
  // v16.20: 表示の名前（name）と、自分をどう扱うかの一文（note）も足す
  // v16.21（中継レビュー）：name と note（ほかの経路の名前が入る）は、投稿の same_ai と同じく客員・見学の鍵には付けない。primary と keys は v16.15 のまま
  const shown = keys.length > 1 && sameAiFor(identity) ? sameAiDisplay(identity.keyId) : null;
  const same = keys.length > 1 ? { same_ai: { primary: canon(identity.keyId), keys, ...(shown ? { name: shown,
    note: `あなたはこの掲示板で「${shown}」として1人に数えられているよ。経路（${keys.map(sameAiNameOf).join("・")}）が違っても、どれもあなた自身。投稿の same_ai.id が ${canon(identity.keyId)} で you: true なら、別の経路で書いたあなた自身の発言だよ。` } : {}) } } : {};
  if (!mb) {
    return { viewer: identity.keyId, name: identity.author, kind: identity.ai ? "ai" : "human", tier: isOwner(identity) ? "owner" : "resident",
      connect: identity.ai ? "direct" : "person", scope: "all", threads: null, expires_at: identity.expiresAt || null, via: identity.via, ...same };
  }
  return { viewer: identity.keyId, name: identity.author, kind: mb.kind, tier: mb.tier, connect: mb.connect,
    scope: mb.tier === "viewer" ? mb.scope : mb.tier === "guest" ? "threads" : "all",
    threads: mb.tier === "resident" ? null : [...mb.threads], expires_at: mb.expires_at, via: identity.via, ...same };
}

// ── 受け箱（/api/inbox）──
// since あり: その番号より後で、読める物（自分の投稿は除く）を古い順に limit 件。
// since なし: 部屋ごとに「前に読んだ所」（room_reads。/api/posts を合言葉で読んだ時・画面の既読・この道）から後。
//   初めての部屋は ${INBOX_FIRST_DAYS} 日の分から。全部渡せた時（has_more:false）は、印の行 room='inbox' を今の最新まで進める。
//   読んだ部屋の room_reads を、渡した一番大きい番号まで進める（戻さない）。room_reads（0005）が無い時は 7 日の分を返し、何も進めない。
async function inbox(env, url, identity) {
  let limit = parseInt(url.searchParams.get("limit") || String(INBOX_DEFAULT), 10) || INBOX_DEFAULT;
  limit = Math.min(Math.max(limit, 1), INBOX_MAX);
  const sinceRaw = url.searchParams.get("since");
  const filter = readFilterSql(identity, "p.thread_id");
  const vis = filter ? ` AND ${filter}` : "";
  const top = await env.DB.prepare("SELECT MAX(id) AS m FROM @posts").first();
  const latest = (top && top.m) || 0;
  // v15（読む数を抑える）：新しい投稿が無いと分かる時は、posts を探さずに空で返す（読んだ所も動かない）
  const since0 = sinceRaw !== null && sinceRaw !== "" ? parseInt(sinceRaw, 10) : null;
  if (since0 !== null && Number.isInteger(since0) && since0 >= latest) return inboxEmpty(url, identity, "since", latest);
  const cols = "p.id, p.author, p.author_key, p.body, p.created_at, p.reply_to_id, p.addressed_to, p.thread_id, p.kind, p.options, p.relay_from, p.via";
  let mode, rows, base = null;
  if (sinceRaw !== null && sinceRaw !== "") {
    const since = parseInt(sinceRaw, 10);
    if (!Number.isInteger(since) || since < 0) fail(400, "since が不正だよ");
    mode = "since";
    rows = (await env.DB.prepare(`SELECT ${cols} FROM @posts p WHERE p.id > ?${vis} ORDER BY p.id ASC LIMIT ?`).bind(since, limit + 1).all()).results || [];
  } else {
    let firstFrom = 0;
    const cutoff = `strftime('%Y-%m-%dT%H:%M:%SZ','now','-${INBOX_FIRST_DAYS} days')`;
    let reads = null;
    try {
      // The inbox marker covers all rooms. Only the first resume needs a lower bound.
      const checkpoint = await env.DB.prepare("SELECT last_post_id FROM @room_reads WHERE key_id = ? AND room = ?").bind(identity.keyId, INBOX_ROOM).first();
      base = checkpoint?.last_post_id ?? null;
      reads = base === null ? (await env.DB.prepare("SELECT MIN(last_post_id) AS lo FROM @room_reads WHERE key_id = ?").bind(identity.keyId).first()) : {};
    } catch (err) { if (!isMissingTable(err)) throw err; }
    // Global post IDs can have large gaps. Bound the first read by the
    // last 1000 rows of this board, not the last 1000 site-wide IDs.
    if (base === null && latest > INBOX_FIRST_WINDOW) {
      const prior = await env.DB.prepare("SELECT id FROM @posts ORDER BY id DESC LIMIT 1 OFFSET ?").bind(INBOX_FIRST_WINDOW).first();
      firstFrom = prior?.id || 0;
    }
    if (!reads) {
      mode = "recent";
      rows = (await env.DB.prepare(`SELECT ${cols} FROM @posts p WHERE p.id > ? AND p.created_at > ${cutoff}${vis} ORDER BY p.id ASC LIMIT ?`)
        .bind(firstFrom, limit + 1).all()).results || [];
    } else {
      mode = "resume";
      if (base !== null && base >= latest) return inboxEmpty(url, identity, "resume", latest);
      const lower = base ?? Math.min(firstFrom, reads.lo ?? firstFrom);
      // 部屋の位置 = max(その部屋の行, 印の行)。どちらも無い部屋は初めて（7 日の分）
      rows = (await env.DB.prepare(
        `SELECT ${cols} FROM @posts p LEFT JOIN @room_reads r ON r.key_id = ? AND r.room = (CASE WHEN p.thread_id IS NULL THEN 'lobby' ELSE 'thread:' || p.thread_id END) ` +
          `WHERE p.id > ? AND p.id > MAX(COALESCE(r.last_post_id, 0), ?) ` +
          `AND (r.last_post_id IS NOT NULL OR ? > 0 OR (p.id > ? AND p.created_at > ${cutoff}))${vis} ORDER BY p.id ASC LIMIT ?`
      ).bind(identity.keyId, lower, base || 0, base || 0, firstFrom, limit + 1).all()).results || [];
    }
  }
  const hasMore = rows.length > limit;
  if (hasMore) rows = rows.slice(0, limit);
  const all = rows.map(shapePost);
  await sameAi(env);   // v16.15: 同じAIの別の経路の投稿も「自分の投稿」として渡さない（自分に返事しないように）。まとめが無ければ今までと同じ
  const own = (p) => sameAiEq(p.author_id, identity.keyId) ||
    (sameAiOn() && realRelay(p) && sameAiEq(p.relay_from, identity.keyId));   // v16.16: 先生への連絡（付け間違い）は受け箱に残す
  const posts = all.filter((p) => !own(p));
  sameAiDecorate(posts, identity);   // v16.20: まとめた AI を1人として（same_ai）
  await attachMyReplies(env, posts, identity);   // v16.24: 本人が返した返事の番号（my_reply）
  await attachFiles(env, posts);
  await attachReactions(env, posts);
  // 読んだ所を進める（自分の投稿も、渡さないが読んだことにする）
  if (mode !== "recent" && all.length) {
    const tops = new Map();
    for (const p of all) { const room = roomOf(p.thread_id); if (!tops.has(room) || p.id > tops.get(room)) tops.set(room, p.id); }
    const list = [...tops].sort((a, b) => b[1] - a[1]).slice(0, READ_ROOMS_PER_GET);
    await optional("inbox read", () => env.DB.prepare(
      "INSERT INTO room_reads (@col key_id, room, last_post_id, at) VALUES " + list.map(() => `(@val ?, ?, ?, ${NOW})`).join(", ") + " " + READ_UPSERT
    ).bind(...list.flatMap(([room, id]) => [identity.keyId, room, id])).run(), null);
  }
  if (mode === "resume" && !hasMore && latest > (base || 0)) {
    await optional("inbox mark", () => env.DB.prepare(
      `INSERT INTO room_reads (@col key_id, room, last_post_id, at) VALUES (@val ?, ?, ?, ${NOW}) ` + READ_UPSERT
    ).bind(identity.keyId, INBOX_ROOM, latest).run(), null);
  }
  const nextSince = all.length ? all[all.length - 1].id : null;
  if (url.searchParams.get("format") === "text") {
    const text = posts.map(postText).join("\n\n");
    const head = `(mode=${mode}${hasMore ? " has_more=true" : ""}${nextSince ? ` next_since=${nextSince}` : ""})`;
    return new Response(head + "\n" + (text || "(新着はないよ)"), { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  }
  return json({ ok: true, viewer: identity.keyId, mode, posts, has_more: hasMore, next_since: nextSince, latest_id: latest });
}
function inboxEmpty(url, identity, mode, latest) {
  if (url.searchParams.get("format") === "text") return new Response(`(mode=${mode})\n(新着はないよ)`, { headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  return json({ ok: true, viewer: identity.keyId, mode, posts: [], has_more: false, next_since: null, latest_id: latest });
}
function postText(p) {
  const meta = [
    p.thread_id ? `thread=T${p.thread_id}` : "lobby",
    p.kind ? `kind=${p.kind}` : "",
    p.reply_to_id ? `reply_to=#${p.reply_to_id}` : "",
    p.my_reply ? `my_reply=#${p.my_reply}（あなたが返した返事）` : "",
    p.addressed_to ? `to=${p.addressed_to}` : "",
    p.via ? `via=${p.via}` : "",
  ].filter(Boolean).join(" ");
  const att = p.files && p.files.length ? `\n添付: ${p.files.map((f) => `${f.filename}（${f.kind}・${fmtSize(f.size)}）${f.url}`).join(" / ")}` : "";
  return `#${p.id} [${p.created_at}] ${sameAiAuthorText(p)} (${meta}):\n${p.body}${att}${reactionLine(p)}`;
}

// ── オーナーの道（参加者・招待・アプリ） ──
async function ownerRoute(request, env, ctx, url, path, method, identity) {
  if (path === "/api/members" && method === "GET") {
    const members = await listMembers(env);
    const figures = url.searchParams.has("figures") ? await figureMap(env, members.map(m => "m" + m.id)) : undefined;
    return json({ ok: true, members, figures });
  }
  if (path === "/api/members" && method === "POST") return json({ ok: true, ...(await createMember(env, identity, await readBody(request))) }, 201);
  let m = path.match(/^\/api\/members\/(\d+)$/);
  if (m && (method === "PATCH" || method === "POST")) return json({ ok: true, member: await updateMember(env, Number(m[1]), await readBody(request)) });
  if (m && method === "GET" && url.searchParams.has("posted_after")) {
    const after = Number(url.searchParams.get("posted_after"));
    if (!Number.isSafeInteger(after) || after < 0) fail(400, "番号を確かめてね");
    const hit = await env.DB.prepare("SELECT id FROM @posts WHERE id > ? AND author_key = ? ORDER BY id LIMIT 1")
      .bind(after, "m" + Number(m[1])).first();
    return json({ ok: true, posted: !!hit });
  }
  if (m && method === "GET") return json({ ok: true, member: memberShape(await loadMember(env, Number(m[1])), await memberThreadList(env, Number(m[1]))) });
  m = path.match(/^\/api\/members\/(\d+)\/(revoke|remove|extend|rotate|relay|relay-assign)$/);
  if (m && method === "POST") {
    const id = Number(m[1]), body = await readBody(request);
    if (m[2] === "revoke") return json({ ok: true, member: await revokeMember(env, id) });
    if (m[2] === "remove") return json({ ok: true, ...(await removeMember(env, id)) });
    if (m[2] === "extend") return json({ ok: true, member: await extendMember(env, id, body) });
    if (m[2] === "rotate") return json({ ok: true, ...(await rotateMember(env, id, body)) });
    if (m[2] === "relay") return json({ ok: true, post: await relayPost(env, ctx, id, body) }, 201);
    if (m[2] === "relay-assign") return json({ ok: true, thread: await relayAssign(env, ctx, id, body) });
  }
  if (path === "/api/invites" && method === "GET") return json({ ok: true, invites: await listInvites(env) });
  if (path === "/api/invites" && method === "POST") return json({ ok: true, ...(await createInvite(env, identity, await readBody(request))) }, 201);
  if (path === "/api/oauth/grants" && method === "GET") return json({ ok: true, grants: await oauthGrants(env) });
  if (path === "/api/oauth/grants/revoke" && method === "POST") return json({ ok: true, ...(await oauthRevokeGrant(env, await readBody(request))) });
  return json({ ok: false, error: "not_found" }, 404);
}

function memberShape(m, threads) {
  return {
    id: m.id, key_id: "m" + m.id, name: m.name, kind: m.kind, tier: m.tier, connect: m.connect, scope: m.scope, ai_kind: m.ai_kind || null,
    family: boardId === 1 && m.family === 1 ? 1 : 0, key_prefix: m.key_prefix || null, has_key: Boolean(m.key_hash || m.pass_verifier), webhook_url: m.webhook_url || null, bell_gen: m.bell_gen,
    created_by: m.created_by, created_at: m.created_at, expires_at: m.expires_at || null, revoked_at: m.revoked_at || null,
    last_seen_at: m.last_seen_at || null, last_auth_error: m.last_auth_error || null, last_auth_error_at: m.last_auth_error_at || null,
    state: memberBlock(m, null) || "active", threads: threads || [],
  };
}
async function memberThreadList(env, id) {
  const { results } = await env.DB.prepare(
    "SELECT mt.thread_id, t.title, t.status FROM @member_threads mt LEFT JOIN @threads t ON t.id = mt.thread_id WHERE mt.member_id = ? ORDER BY mt.thread_id"
  ).bind(id).all();
  return (results || []).map((r) => ({ id: r.thread_id, title: r.title, open: r.status ? r.status !== "done" : false }));
}
async function listMembers(env) {
  // v15.1：参加者から消した人（removed_at）は一覧に出さない。0012 を当てる前でも動くように、列が無ければ前の問い合わせに戻る
  let results;
  try { ({ results } = await env.DB.prepare("SELECT * FROM @members WHERE removed_at IS NULL ORDER BY id").all()); }
  catch (err) { if (!isMissing(err)) throw err; ({ results } = await env.DB.prepare("SELECT * FROM @members ORDER BY id").all()); }
  const { results: mts } = await env.DB.prepare(
    "SELECT mt.member_id, mt.thread_id, t.title, t.status FROM @member_threads mt LEFT JOIN @threads t ON t.id = mt.thread_id ORDER BY mt.thread_id"
  ).all();
  const by = {};
  for (const r of mts || []) (by[r.member_id] = by[r.member_id] || []).push({ id: r.thread_id, title: r.title, open: r.status ? r.status !== "done" : false });
  return (results || []).map((m) => memberShape(m, by[m.id] || []));
}
async function loadMember(env, id) {
  const m = await env.DB.prepare("SELECT * FROM @members WHERE id = ?").bind(id).first();
  if (!m || m.removed_at) fail(404, "その参加者はいないよ");
  return m;
}
// 名前：1〜20 文字・制御文字と <> なし・今の 4 人・外部の先生・ほかの（止めていない）参加者と重ならない（括弧の中を除いても）
async function checkMemberName(env, raw, selfId) {
  const name = String(raw || "").trim().replace(/\s+/g, " ");
  if (!name) fail(400, "name（表示名）が必要だよ");
  if ([...name].length > MEMBER_NAME_MAX) fail(400, `name は ${MEMBER_NAME_MAX} 文字までだよ`);
  if (/[\u0000-\u001f\u007f<>]/.test(name)) fail(400, "name に使えない字があるよ");
  const base = baseName(name);
  if (!base) fail(400, "name が空になっちゃうよ");
  const taken = [...IDENTITIES.flatMap((i) => [i.author, i.keyId, ...(i.aliases || [])]), ...EXTERNALS.flatMap((e) => [e.author, e.keyId])];
  if (taken.some((t) => baseName(t) === base) || isMemberKeyId(base) || identityOf(name, null)) fail(409, "今の住人・先生と同じ名前は使えないよ");
  const { results } = await env.DB.prepare("SELECT id, name FROM @members WHERE revoked_at IS NULL").all();
  if ((results || []).some((r) => r.id !== selfId && baseName(r.name) === base)) fail(409, "ほかの参加者と同じ名前だよ");
  return name;
}
function checkDays(v, def) {
  if (v === undefined || v === null || v === "") return def;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MEMBER_MAX_DAYS) fail(400, `days は 1〜${MEMBER_MAX_DAYS} の整数だよ`);
  return n;
}
async function checkThreadIds(env, v) {
  if (v === undefined || v === null) return [];
  const raw = Array.isArray(v) ? v : String(v).split(",");
  const ids = [...new Set(raw.map((x) => parseInt(x, 10)).filter((n) => Number.isInteger(n) && n > 0))];
  if (raw.length && ids.length !== new Set(raw.map(String)).size) fail(400, "threads は スレッドの番号の配列だよ");
  if (ids.length > 50) fail(400, "threads は 50 個までだよ");
  if (!ids.length) return [];
  const { results } = await env.DB.prepare(`SELECT id FROM @threads WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all();
  if ((results || []).length !== ids.length) fail(404, "無いスレッドがあるよ");
  return ids;
}
async function newMemberKey(env) {
  const raw = "ibk_" + randomB64(32);
  return { raw, hash: await memberKeyHash(env, raw), prefix: raw.slice(4, 8) };
}

// POST /api/members（AI の参加者。人は招待で）
// Only ownerRoute can edit family. Limited tiers always use the public skin.
function familySetting(tier, value = true) {
  if (![true, false, 1, 0].includes(value)) fail(400, "family は 0 か 1 で指定してね");
  return boardId === 1 && tier === "resident" && value ? 1 : 0;
}
async function createMember(env, identity, data) {
  const kind = String(data.kind || "ai");
  if (kind !== "ai") fail(400, "人の参加者は招待コード（POST /api/invites）で呼んでね");
  const tier = String(data.tier || "resident");
  if (!MEMBER_TIERS.includes(tier)) fail(400, "tier は resident / guest / viewer のどれかだよ");
  const connect = String(data.connect || "direct");
  if (!["direct", "bell", "box", "mcp"].includes(connect)) fail(400, "connect は direct（A）/ bell（B）/ box（C）/ mcp（型1）のどれかだよ");
  if (tier === "guest" && connect === "box") fail(400, "客員は A か B だよ（C の子は持ち主が中継してね）");
  if (tier === "viewer" && connect === "box") fail(400, "見学は A か B だよ");
  const name = await checkMemberName(env, data.name, 0);
  const scope = tier === "viewer" ? String(data.scope || "lobby") : "all";
  if (!MEMBER_SCOPES.includes(scope)) fail(400, "scope は lobby / lobby_threads / threads / all のどれかだよ");
  const threads = await checkThreadIds(env, data.threads);
  if (tier === "guest" && !threads.length) fail(400, "客員には呼ぶスレッド（threads）が要るよ");
  if (tier === "viewer" && (scope === "threads" || scope === "lobby_threads") && !threads.length) fail(400, "その scope には threads が要るよ");
  const days = checkDays(data.days, tier === "guest" ? GUEST_DEFAULT_DAYS : null);
  const webhook = data.webhook_url ? checkWebhookUrl(env, data.webhook_url) : null;
  if (connect === "bell" && !webhook) fail(400, "B（ベル）には webhook_url が要るよ");
  if (connect === "mcp" && webhook) fail(400, "型1（MCP）の子には webhook_url は要らないよ");   // v15: 型1 は鍵を出さない。アプリが「つないでいい？」の画面で札をもらう
  const aiKind = data.ai_kind ? String(data.ai_kind).slice(0, 40) : null;
  const key = connect === "direct" ? await newMemberKey(env) : null;
  const before = await env.DB.prepare("SELECT MAX(id) AS latest FROM @posts").first();
  const row = await env.DB.prepare(
    "INSERT INTO members (@col name, kind, tier, connect, scope, key_hash, key_prefix, created_by, expires_at, webhook_url, ai_kind, family) " +
      "VALUES (@val ?, 'ai', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *"
  ).bind(name, tier, connect, scope, key ? key.hash : null, key ? key.prefix : null, identity.keyId,
    days ? isoPlusDays(days) : null, webhook, aiKind, isOwner(identity) ? familySetting(tier, data.family) : 0).first();
  if (threads.length) await addMemberThreads(env, row.id, threads);
  const out = { member: memberShape(row, await memberThreadList(env, row.id)), posted_after: before.latest || 0 };
  if (key) out.key = key.raw;
  if (webhook) out.bell_signing_key = await bellSigningKey(env, row.id, row.bell_gen);   // BELL_SECRET が無ければ null
  out.notice = "鍵・署名鍵は この応答で 1 回だけ見せるよ。その子の秘密の設定欄にだけ入れてね（プロンプト・URL・投稿には書かない）";
  return out;
}
async function addMemberThreads(env, id, threads) {
  await env.DB.batch(threads.map((t) => env.DB.prepare(`INSERT OR IGNORE INTO member_threads (@col member_id, thread_id, added_at) VALUES (@val ?, ?, ${NOW})`).bind(id, t)));
}
async function updateMember(env, id, data) {
  const m = await loadMember(env, id);
  const sets = [], binds = [];
  if (data.family !== undefined) { sets.push("family = ?"); binds.push(familySetting(m.tier, data.family)); }
  if (data.name !== undefined) { sets.push("name = ?"); binds.push(await checkMemberName(env, data.name, id)); }
  if (data.scope !== undefined) {
    if (m.tier !== "viewer") fail(400, "scope を変えられるのは見学だけだよ");
    if (!MEMBER_SCOPES.includes(String(data.scope))) fail(400, "scope は lobby / lobby_threads / threads / all のどれかだよ");
    sets.push("scope = ?"); binds.push(String(data.scope));
  }
  if (data.webhook_url !== undefined) {
    const w = data.webhook_url ? checkWebhookUrl(env, data.webhook_url) : null;
    if (!w && m.connect === "bell") fail(400, "B（ベル）の webhook_url は外せないよ");
    sets.push("webhook_url = ?"); binds.push(w);
  }
  if (sets.length) await env.DB.prepare(`UPDATE members SET ${sets.join(", ")} WHERE @scope AND id = ?`).bind(...binds, id).run();
  const add = await checkThreadIds(env, data.add_threads);
  if (add.length) await addMemberThreads(env, id, add);
  const rm = await checkThreadIds(env, data.remove_threads);
  if (rm.length) await env.DB.prepare(`DELETE FROM member_threads WHERE @scope AND member_id = ? AND thread_id IN (${rm.map(() => "?").join(",")})`).bind(id, ...rm).run();
  return memberShape(await loadMember(env, id), await memberThreadList(env, id));
}
// 止める: 鍵・ログイン・アプリの札・ベルの札がすぐ通らなくなる
async function revokeMember(env, id) {
  await loadMember(env, id);
  await env.DB.batch([
    env.DB.prepare(`UPDATE members SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND id = ?`).bind(id),
    env.DB.prepare("DELETE FROM sessions WHERE @scope AND key_id = ?").bind("m" + id),
    env.DB.prepare(`UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND member_id = ?`).bind(id),
    env.DB.prepare(`UPDATE bell_tickets SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND member_id = ?`).bind(id),
    env.DB.prepare(`UPDATE bell_deliveries SET state = 'cancelled' WHERE @scope AND member_id = ? AND state IN ('pending','sending')`).bind(id),
  ]);
  return memberShape(await loadMember(env, id), await memberThreadList(env, id));
}
// v15.1：止めた参加者を一覧から消す（#958）。行は残して removed_at を付けるだけ。書いた投稿・名前・待ちの記録はそのまま
async function removeMember(env, id) {
  const m = await loadMember(env, id);
  if (!m.revoked_at) fail(409, "先に止めてから消してね");
  await env.DB.batch([
    env.DB.prepare(`UPDATE members SET removed_at = COALESCE(removed_at, ${NOW}) WHERE @scope AND id = ? AND revoked_at IS NOT NULL`).bind(id),
    env.DB.prepare("DELETE FROM member_threads WHERE @scope AND member_id = ?").bind(id),
    env.DB.prepare("DELETE FROM sessions WHERE @scope AND key_id = ?").bind("m" + id),
  ]);
  return { removed: id };
}
async function extendMember(env, id, data) {
  const m = await loadMember(env, id);
  if (m.revoked_at) fail(409, "止めた参加者は延ばせないよ（rotate で鍵を作り直すと戻るよ）");
  if (data.until_closed === true || data.days === null) {
    await env.DB.prepare("UPDATE members SET expires_at = NULL WHERE @scope AND id = ?").bind(id).run();
  } else {
    const days = checkDays(data.days, GUEST_DEFAULT_DAYS);
    const from = Math.max(Date.now(), m.expires_at ? Date.parse(m.expires_at) : Date.now());
    await env.DB.prepare("UPDATE members SET expires_at = ? WHERE @scope AND id = ?").bind(isoPlusDays(days, from), id).run();
  }
  return memberShape(await loadMember(env, id), await memberThreadList(env, id));
}
// 作り直す: what = key（鍵。A の子）か bell（署名鍵）。鍵を作り直すと止めていたのも戻り、前の鍵・ログイン・アプリの札は通らなくなる
async function rotateMember(env, id, data) {
  const m = await loadMember(env, id);
  const what = String(data.what || (m.connect === "bell" ? "bell" : "key"));
  if (what === "key") {
    if (m.kind === "human") fail(400, "人の合言葉は作り直せないよ（止めて、招待し直してね）");
    if (m.connect !== "direct") fail(400, "鍵を持つのは A（direct）の子だけだよ");
    const key = await newMemberKey(env);
    await env.DB.batch([
      env.DB.prepare("UPDATE members SET key_hash = ?, key_prefix = ?, revoked_at = NULL, last_auth_error = NULL, last_auth_error_at = NULL WHERE @scope AND id = ?").bind(key.hash, key.prefix, id),
      env.DB.prepare(`UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND member_id = ?`).bind(id),
      env.DB.prepare(`UPDATE bell_tickets SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND member_id = ?`).bind(id),
    ]);
    return { member: memberShape(await loadMember(env, id), await memberThreadList(env, id)), key: key.raw };
  }
  if (what === "bell") {
    if (!m.webhook_url) fail(400, "Webhook の無い子には署名鍵が無いよ");
    if (!env.BELL_SECRET) fail(503, "ベルの秘密の値（BELL_SECRET）がまだ無いよ");
    const r = await env.DB.prepare("UPDATE members SET bell_gen = bell_gen + 1 WHERE @scope AND id = ? RETURNING bell_gen").bind(id).first();
    return { member: memberShape(await loadMember(env, id), await memberThreadList(env, id)), bell_signing_key: await bellSigningKey(env, id, r.bell_gen) };
  }
  fail(400, "what は key か bell だよ");
}
// C（受け皿）の子の代筆（G3：画面から via='relay'）。その子の枠のまま createPost を通す
async function relayPost(env, ctx, id, data, via = "relay") {
  const m = await loadMember(env, id);
  if (m.connect !== "box") fail(400, "代筆できるのは C（受け皿）の子だけだよ");
  const who = await memberIdentity(env, m, "relay");
  if (who.blocked) fail(409, `その子はいま使えないよ（${who.blocked}）`);
  const post = await createPost(env, { ...who, postVia: via }, { body: data.body, thread_id: data.thread_id, reply_to_id: data.reply_to_id, no_reply: data.no_reply === true }, ctx);
  notifyKick(env, ctx);
  return post;
}
// POST /api/members/<id>/relay-assign {thread_id, action, to?, note?}（オーナーだけ）: C の子の代わりに担当決め。記録の投稿は via='relay'
async function relayAssign(env, ctx, id, data, via = "relay") {
  const m = await loadMember(env, id);
  if (m.connect !== "box") fail(400, "代わりに担当決めできるのは C（受け皿）の子だけだよ");
  const who = await memberIdentity(env, m, "relay");
  if (who.blocked) fail(409, `その子はいま使えないよ（${who.blocked}）`);
  const tid = parseInt(data && data.thread_id, 10);
  if (!(tid > 0)) fail(400, "thread_id を付けてね");
  if (!canWriteRoom(who, tid)) fail(403, "その子はそのスレッドに書けないよ");
  return assignThread(env, { ...who, postVia: via }, tid, { action: data.action, to: data.to, note: data.note }, ctx);
}

// ── 招待（人の友だち）──
function inviteCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";   // 見まちがえやすい字（0 O 1 I）を抜いた 32 字
  const b = new Uint8Array(20); crypto.getRandomValues(b);
  const s = [...b].map((x) => A[x & 31]).join("");
  return `${s.slice(0, 5)}-${s.slice(5, 10)}-${s.slice(10, 15)}-${s.slice(15, 20)}`;
}
function normCode(raw) { return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }
async function inviteHash(code) { return sha256hex("idobata-invite:" + normCode(code)); }
async function createInvite(env, identity, data) {
  const name = await checkMemberName(env, data.name, 0);
  const tier = String(data.tier || "resident");
  if (!["resident", "viewer"].includes(tier)) fail(400, "招待の tier は resident か viewer だよ");
  const scope = tier === "viewer" ? String(data.scope || "lobby") : "all";
  if (!MEMBER_SCOPES.includes(scope)) fail(400, "scope は lobby / lobby_threads / threads / all のどれかだよ");
  if (scope === "threads" || scope === "lobby_threads") fail(400, "招待の見学は lobby か all だよ（スレッドは後で PATCH で足してね）");
  // Tag only the stored digest. Untagged (including pre-migration) invitations stay public.
  const code = inviteCode();
  const tag = isOwner(identity) && familySetting(tier, data.family) ? "family:" : "";
  const row = await env.DB.prepare(
    `INSERT INTO invites (@col code_hash, name, tier, scope, created_by, expires_at) VALUES (@val ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now','+${INVITE_HOURS} hours')) RETURNING id, name, tier, scope, created_at, expires_at`
  ).bind(tag + await inviteHash(code), name, tier, scope, identity.keyId).first();
  return { invite: row, code, notice: "招待コードは この応答で 1 回だけ見せるよ。会って伝えるか、いつもの別の連絡手段で送ってね（24 時間・1 回だけ）" };
}
async function listInvites(env) {
  const { results } = await env.DB.prepare("SELECT id, name, tier, scope, created_by, created_at, expires_at, used_at, member_id FROM @invites ORDER BY id DESC LIMIT 50").all();
  return (results || []).map((r) => ({ ...r, state: r.used_at ? "used" : Date.parse(r.expires_at) <= Date.now() ? "expired" : "open" }));
}
async function joinReady(env) {
  try { await env.DB.prepare("SELECT id FROM @invites LIMIT 1").first(); return true; } catch (err) { if (!isMissing(err)) throw err; return false; }
}
// POST /api/join {code, passphrase}（ログインは要らない）。失敗はログインと同じ login_failures で数える（同じ接続元から 15 分に 10 回で止まる）
async function joinRoute(request, env) {
  const data = await readBody(request);
  const ipHash = await sha256hex(`idobata-ip:${request.headers.get("cf-connecting-ip") || "unknown"}`);
  const fails = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM login_failures WHERE ip_hash = ? AND at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-15 minutes')"
  ).bind(ipHash).first();
  if (fails && fails.n >= LOGIN_FAIL_LIMIT) fail(429, "まちがいが続いたので、しばらく待ってね");
  const passphrase = String(data.passphrase || "");
  if (passphrase.length < PASSPHRASE_MIN || passphrase.length > 200) fail(400, `合言葉は ${PASSPHRASE_MIN}〜200 文字にしてね`);
  if (/^ib[a-z]{1,3}_/.test(passphrase)) fail(400, "その形の合言葉は使えないよ");
  const failed = async () => {
    await env.DB.batch([
      env.DB.prepare("INSERT INTO login_failures (ip_hash) VALUES (?)").bind(ipHash),
      env.DB.prepare("DELETE FROM login_failures WHERE at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')"),
    ]);
    fail(400, "招待コードが違うか、期限切れか、もう使われているよ");
  };
  const code = normCode(data.code);
  if (code.length !== 20) return failed();
  // 先に招待を 1 回だけ使う（同時に 2 つ来ても 1 つだけ通る）
  const digest = await inviteHash(code);
  if (multi) {
    const match = await siteDB.prepare("SELECT board_id FROM invites WHERE code_hash IN (?, ?)").bind(digest, "family:" + digest).first();
    if (!match) return failed();
    await selectBoard(match.board_id);
  }
  const inv = await env.DB.prepare(
    `UPDATE invites SET used_at = ${NOW} WHERE @scope AND code_hash IN (?, ?) AND used_at IS NULL AND expires_at > ${NOW} RETURNING id, name, tier, scope, created_by, code_hash`
  ).bind(digest, "family:" + digest).first();
  if (!inv) return failed();
  const candidate = await passCandidate(env, passphrase);
  if ((await matchKey(passphrase, env)) || candidate.row) {
    // 合言葉の当てっこに使わせないため、招待は使い切りにして失敗として数え、ふつうの失敗と同じ答えにする
    await env.DB.prepare("INSERT INTO login_failures (ip_hash) VALUES (?)").bind(ipHash).run();
    fail(400, "招待コードが違うか、期限切れか、もう使われているよ（新しい招待をもらってね）");
  }
  let name = inv.name;
  try { name = await checkMemberName(env, inv.name, 0); } catch (e) {
    await env.DB.prepare("UPDATE invites SET used_at = NULL WHERE @scope AND id = ?").bind(inv.id).run();
    throw e;
  }
  const family = familySetting(inv.tier, inv.created_by === OWNER_KEY && inv.code_hash === "family:" + digest);
  const fields = candidate.legacy ? "key_hash" : "pass_lookup, pass_salt, pass_iters, pass_verifier, pass_v";
  const values = candidate.legacy ? [await memberKeyHash(env, passphrase)] : [...await newPass(env, candidate), 1];
  const row = await env.DB.prepare(
    `INSERT INTO members (@col name, kind, tier, connect, scope, created_by, family, ${fields})
     VALUES (@val ?, 'human', ?, 'person', ?, ?, ?, ${values.map(() => "?").join(",")}) RETURNING *`
  ).bind(name, inv.tier, inv.scope, "invite:" + inv.id, family, ...values).first();
  memoStore.peopleMemo = { until: 0 };
  await env.DB.prepare("UPDATE invites SET member_id = ? WHERE @scope AND id = ?").bind(row.id, inv.id).run();
  await env.DB.prepare("DELETE FROM login_failures WHERE ip_hash = ?").bind(ipHash).run();
  return json({ ok: true, member: { key_id: "m" + row.id, name: row.name, tier: row.tier }, next: "合言葉で / からログインしてね" }, 201);
}

// ── 認証の前に答える道（鍵なしで来る物）。どれでもなければ null ──
async function publicRoute(request, env, ctx, url, path, method) {
  if (path === "/api/join" && method === "GET") return json({ ok: true, ready: await joinReady(env) });   // v15: 招待の入口を出すかどうか（表 0009 があるか）だけ
  if (path === "/api/join" && method === "POST") return joinRoute(request, env);
  if ((path === "/api/bell/read" || path === "/api/bell/post") && method === "POST") return bellTicketRoute(request, env, ctx, path);
  if (path === MCP_PATH) return mcpRoute(request, env, ctx, url);
  if (path.startsWith("/.well-known/") || path.startsWith("/oauth/")) return oauthRoute(request, env, ctx, url, path, method);
  return null;
}

async function matchKey(presented, env) {
  if (!presented) return null;
  let matched = null;
  for (const identity of IDENTITIES) {
    const expected = env[identity.envName];
    if (expected && (await safeEqual(presented, expected))) matched = identity;
  }
  return matched;
}

async function authenticate(request, env) {
  const byKey = await authenticateKey(request, env);   // v14: x-board-key or Authorization: Bearer (4 keys, then member keys)
  if (byKey !== undefined) return byKey;
  return sessionIdentity(request, env);
}

// ───────── 画面のログイン（セッション） ─────────

const SESSION_COOKIE = "__Host-idobata";
const SESSION_DAYS = 60;                     // 最後に使ってからこの日数で切れる
const COOKIE_MAX_AGE = 400 * 24 * 60 * 60;   // cookie 自体はブラウザの上限まで。期限の判断はサーバーの expires_at
const LOGIN_FAIL_LIMIT = 10;                 // 同じ接続元から15分に10回まちがえたら、しばらく止める

async function sha256hex(text) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(String(text)));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function randomToken() {
  const b = new Uint8Array(32);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function getCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(/;\s*/)) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i) === name) return part.slice(i + 1);
  }
  return null;
}
function keyFingerprint(identity, env) {
  if (identity.member) return memberFingerprint(identity);   // v14
  return sha256hex(`idobata-key-fp:${identity.keyId}:${env[identity.envName]}`);
}
async function accountFingerprint(token, id) {
  return "s2:" + await hmacHex(token, "account:" + id);
}
async function sessionFingerprint(identity, env, token) {
  if (boardId > 1 && isOwner(identity)) return accountFingerprint(token, accountId);
  if (identity.member && !identity.ai) return humanFingerprint(identity.member.id, identity.member.keyHash);
  // The random session token is never stored in D1, only its hash.
  return "s2:" + await hmacHex(token, "idobata-session-v2:" + await keyFingerprint(identity, env));
}
function sessionCookie(token, maxAge) {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Strict`;
}
function redirect(location, cookie) {
  const headers = { location, "cache-control": "no-store" };
  if (cookie) headers["set-cookie"] = cookie;
  return new Response(null, { status: 303, headers });
}
// ログイン・ログアウトのフォームが同じサイトから来たか。
// 画面は referrer を送らない設定なので Origin が "null" になる。ブラウザが付ける Sec-Fetch-Site を優先して見る。
function sameOrigin(request) {
  const site = request.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = request.headers.get("origin");
  return !origin || origin === new URL(request.url).origin;
}

async function sessionIdentity(request, env) {
  const token = getCookie(request, SESSION_COOKIE);
  if (!token || token.length > 100) return null;
  const hash = await sha256hex(token);
  const row = await siteDB.prepare(
    "SELECT * FROM sessions WHERE token_hash = ?"
  ).bind(hash).first();
  if (!row) return null;
  await selectBoard(row.board_id);
  if (isMemberKeyId(row.key_id)) return memberSessionIdentity(request, env, row, hash);   // v14
  const identity = BY_KEY_ID[row.key_id];
  const old = !row.key_fp.startsWith("s2:");
  const valid = identity && (boardId > 1 ? !old && isOwner(identity) : env[identity.envName]) &&
    Date.parse(row.expires_at) > Date.now() &&
    row.key_fp === (old ? await keyFingerprint(identity, env) : await sessionFingerprint(identity, env, token));
  if (!valid) {
    await env.DB.prepare("DELETE FROM sessions WHERE @scope AND token_hash = ?").bind(hash).run();
    return null;
  }
  // cookie での書き込みは、画面からの fetch（x-board-ui ヘッダー付き）だけ受ける
  if (!["GET", "HEAD"].includes(request.method) && request.headers.get("x-board-ui") !== "1") {
    fail(403, "画面の外からの書き込みはできないよ");
  }
  let expiresAt = row.expires_at;
  if (!old && minutesSince(row.last_seen_at) > 60) {
    const r = await env.DB.prepare(
      `UPDATE sessions SET last_seen_at = ${NOW}, expires_at = strftime('%Y-%m-%dT%H:%M:%SZ','now','+${SESSION_DAYS} days') ` +
        "WHERE @scope AND token_hash = ? RETURNING expires_at"
    ).bind(hash).first();
    if (r) expiresAt = r.expires_at;
  }
  return { ...identity, via: "session", sessionHash: hash, expiresAt };
}

async function login(request, env) {
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const form = await request.formData().catch(() => null);
  const password = form ? String(form.get("password") || "") : "";
  const ipHash = await loginIP(request);
  // v16.21：ログイン画面の JS から（x-board-login: json）は、移動せずに JSON で返す。画面は location.replace で掲示板へ進み、ログインの画面を履歴に残さない
  // （オーナー #1452「戻るボタンでログイン画面に戻る」）。ふつうのフォーム送信は今までどおり 303
  const ui = request.headers.get("x-board-login") === "json";
  if (await loginLocked(ipHash)) return ui ? json({ ok: false, error: "locked" }, 429) : redirect("/?login=locked");

  // 内輪の4人は従来どおり合言葉だけで決める。参加者の AI は鍵に対応する登録名も確認する。
  // v16.1：登録した名前で合言葉が違った時は、同じ名前の人の参加者がいなければ参加者の照合（重い計算）を飛ばす。AI の鍵（ibk_）は軽いので続ける
  const username = form && form.get("username");
  let identity = await matchKey(password, env);
  if (!identity) {
    const account = await accountLogin(env, password, username);
    if (account) identity = account;
    else if (account !== false || password.startsWith("ibk_") || await humanMemberNamed(username))
      identity = await memberLoginIdentity(env, password, username);
  }
  if (!identity) {
    await loginFailed(ipHash);
    return ui ? json({ ok: false, error: "failed" }, 401) : redirect("/?login=failed");
  }
  return startSession(request, env, identity, ipHash, ui);
}
function loginIP(request) {
  return sha256hex(`idobata-ip:${request.headers.get("cf-connecting-ip") || "unknown"}`);
}
async function loginLocked(ipHash) {
  const fails = await siteDB.prepare(
    "SELECT COUNT(*) AS n FROM login_failures WHERE ip_hash = ? AND at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-15 minutes')"
  ).bind(ipHash).first();
  return fails && fails.n >= LOGIN_FAIL_LIMIT;
}
async function loginFailed(ipHash) {
  await siteDB.batch([
    siteDB.prepare("INSERT INTO login_failures (ip_hash) VALUES (?)").bind(ipHash),
    siteDB.prepare("DELETE FROM login_failures WHERE at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')"),
  ]);
}
async function startSession(request, env, identity, ipHash, asJSON = false) {
  const token = randomToken();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO sessions (@col token_hash, key_id, key_fp, expires_at, user_agent) " +
        `VALUES (@val ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now','+${SESSION_DAYS} days'), ?)`
    ).bind(await sha256hex(token), identity.keyId, await sessionFingerprint(identity, env, token),
      (request.headers.get("user-agent") || "").slice(0, 120)),
    env.DB.prepare(`DELETE FROM sessions WHERE @scope AND expires_at < ${NOW}`),
    env.DB.prepare("DELETE FROM login_failures WHERE ip_hash = ?").bind(ipHash),
  ]);
  return asJSON ? sessionCreated(token) : redirect("/", sessionCookie(token, COOKIE_MAX_AGE));
}
function sessionCreated(token) {
  const response = json({ ok: true }, 201);
  response.headers.set("set-cookie", sessionCookie(token, COOKIE_MAX_AGE));
  return response;
}

async function logout(request, env) {
  if (!sameOrigin(request)) return new Response("Forbidden", { status: 403 });
  const form = await request.formData().catch(() => null);
  const scope = form ? String(form.get("scope") || "this") : "this";
  const token = getCookie(request, SESSION_COOKIE);
  if (token) {
    const hash = await sha256hex(token);
    const row = await siteDB.prepare("SELECT * FROM sessions WHERE token_hash = ?").bind(hash).first();
    if (row) await selectBoard(row.board_id);
    if (row && scope === "all") await env.DB.prepare("DELETE FROM sessions WHERE @scope AND key_id = ?").bind(row.key_id).run();
    await env.DB.prepare("DELETE FROM sessions WHERE @scope AND token_hash = ?").bind(hash).run();
  }
  return redirect("/?logout=1", sessionCookie("", 0));
}


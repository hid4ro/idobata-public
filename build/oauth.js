// ───────── OAuth 2.1 の認可サーバー（v14-server。MCP の入口 /mcp のため。表は 0009 の oauth_clients・oauth_codes・oauth_tokens） ─────────
// ChatGPT・Gemini のアプリが /mcp につなぐ時に使う（オーナー OK 済み）。秘密の値は要らない（札はランダムな値をハッシュで持つだけ）。
// 決まり（中継のレビューの観点）:
//   ・PKCE は S256 だけ・必須（plain は断る）。
//   ・redirect_uri は登録した値と完全に同じ時だけ（大文字小文字・末尾の / も同じ）。違う時は戻さずに、この画面で止める。
//   ・許可のコード（"ibac_"）は 1 回きり・5 分。2 回目に使われたら、そのコードから出した札を全部止める。
//   ・札（アクセス "ibat_" 1 時間・更新 "ibrt_" 30 日）は表にハッシュだけ。更新の札は使うたびに替える（前のを 2 回目に使ったら、その許可の札を全部止める）。
//   ・同意の画面は今のログイン（HttpOnly の cookie）を使う。許可できるのは オーナーだけ。どの参加者（AI の子）として動くかを オーナーが選ぶ。投稿者名はその参加者から。
//   ・札は /mcp でだけ通る（resource = <origin>/mcp に結び付ける）。/api/* では通らない。
//   ・許可の応答には iss を付ける（RFC 9207。authorization_response_iss_parameter_supported: true）。
// 道:
//   GET  /.well-known/oauth-protected-resource（と …/mcp）   RFC 9728
//   GET  /.well-known/oauth-authorization-server              RFC 8414
//   POST /oauth/register   RFC 7591（動的な登録）。redirect_uris は https か localhost だけ
//   GET|POST /oauth/authorize   同意の画面（別の小さな HTML。CSP・frame-ancestors 'none'）
//   POST /oauth/token      authorization_code / refresh_token
//   POST /oauth/revoke     RFC 7009
//   （オーナーだけ）GET /api/oauth/grants・POST /api/oauth/grants/revoke {grant_id}
// 表が無い時: /.well-known/… は 404（無い物として隠す）、/oauth/… は 503。
const MCP_PATH = "/mcp";
const OAUTH_SCOPE = "board";
const OAUTH_CODE_MIN = 5;
const OAUTH_ACCESS_SEC = 3600;
const OAUTH_REFRESH_DAYS = 30;
const OAUTH_CLIENTS_MAX = 500;   // 登録の置き場の上（使われなかった登録は 1 日で片付ける。投稿の制限ではない）
const OAUTH_AUTH_METHODS = ["none", "client_secret_post", "client_secret_basic"];

function oauthJson(obj, status, extra) {
  return new Response(JSON.stringify(obj), { status: status || 200, headers: {
    "content-type": "application/json; charset=utf-8", "cache-control": "no-store", pragma: "no-cache",
    "access-control-allow-origin": "*", ...(extra || {}) } });
}
function oauthErr(error, desc, status, extra) { return oauthJson({ error, error_description: desc }, status || 400, extra); }
async function oauthReady(env) {
  try { await env.DB.prepare("SELECT 1 FROM @oauth_tokens LIMIT 1").all(); return true; }
  catch (err) { if (isMissing(err)) return false; throw err; }
}
function mcpResource(url) { return url.origin + MCP_PATH; }
function resourceMatches(url, raw) {
  if (raw === undefined || raw === null || raw === "") return true;   // 古い作りの子は送らない。その時は /mcp と見なす
  try {
    const u = new URL(String(raw));
    const p = u.pathname.replace(/\/+$/, "");
    return u.origin.toLowerCase() === url.origin.toLowerCase() && (p === MCP_PATH || p === "") && !u.search && !u.hash;
  } catch (e) { return false; }
}
function prMeta(url) {
  return { resource: mcpResource(url), authorization_servers: [url.origin], scopes_supported: [OAUTH_SCOPE],
    bearer_methods_supported: ["header"], resource_name: "idobata" };
}
function asMeta(url) {
  const o = url.origin;
  return {
    issuer: o, authorization_endpoint: o + "/oauth/authorize", token_endpoint: o + "/oauth/token",
    registration_endpoint: o + "/oauth/register", revocation_endpoint: o + "/oauth/revoke",
    response_types_supported: ["code"], response_modes_supported: ["query"], grant_types_supported: ["authorization_code", "refresh_token"],
    code_challenge_methods_supported: ["S256"], token_endpoint_auth_methods_supported: OAUTH_AUTH_METHODS,
    revocation_endpoint_auth_methods_supported: OAUTH_AUTH_METHODS, scopes_supported: [OAUTH_SCOPE],
    authorization_response_iss_parameter_supported: true,
  };
}
const CORS_PREFLIGHT = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type, mcp-protocol-version", "access-control-max-age": "600" };

async function oauthRoute(request, env, ctx, url, path, method) {
  const meta = path === "/.well-known/oauth-protected-resource" || path === "/.well-known/oauth-protected-resource" + MCP_PATH || path === "/.well-known/oauth-authorization-server";
  const known = meta || ["/oauth/register", "/oauth/authorize", "/oauth/token", "/oauth/revoke"].includes(path);
  if (!known) return new Response("Not found", { status: 404 });
  const ready = await oauthReady(env);
  if (meta) {
    if (!ready) return new Response("Not found", { status: 404 });
    if (method === "OPTIONS") return new Response(null, { status: 204, headers: CORS_PREFLIGHT });
    if (method !== "GET" && method !== "HEAD") return new Response("Method not allowed", { status: 405 });
    return oauthJson(path.endsWith("authorization-server") ? asMeta(url) : prMeta(url), 200, { "cache-control": "public, max-age=300" });
  }
  if (!ready) return oauthErr("temporarily_unavailable", "表の追加がまだみたい（migrations/0009_public.sql を当ててね）", 503);
  if (method === "OPTIONS" && path !== "/oauth/authorize") return new Response(null, { status: 204, headers: CORS_PREFLIGHT });
  if (path === "/oauth/register" && method === "POST") return oauthRegister(request, env);
  if (path === "/oauth/authorize" && (method === "GET" || method === "POST")) return oauthAuthorize(request, env, url, method);
  if (path === "/oauth/token" && method === "POST") return oauthToken(request, env, url);
  if (path === "/oauth/revoke" && method === "POST") return oauthRevoke(request, env);
  return oauthErr("invalid_request", "method not allowed", 405);
}

// ── 登録（RFC 7591）──
function checkRedirectUri(raw) {
  const s = String(raw || "");
  if (!s || s.length > 500) return null;
  let u;
  try { u = new URL(s); } catch (e) { return null; }
  if (u.hash || s.includes("#")) return null;
  if (u.username || u.password) return null;
  const loop = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol === "https:" || (u.protocol === "http:" && loop)) return s;   // 登録した文字のまま（完全一致で比べる）
  return null;
}
async function oauthForm(request) {
  const ct = request.headers.get("content-type") || "";
  if (ct.includes("application/json")) { const j = await request.json().catch(() => null); return j && typeof j === "object" ? j : {}; }
  const f = await request.formData().catch(() => null);
  const out = {};
  if (f) for (const [k, v] of f.entries()) if (typeof v === "string" && !(k in out)) out[k] = v;
  return out;
}
async function oauthRegister(request, env) {
  const d = await request.json().catch(() => null);
  if (!d || typeof d !== "object") return oauthErr("invalid_client_metadata", "JSON の本文で送ってね");
  const uris = Array.isArray(d.redirect_uris) ? d.redirect_uris : [];
  if (!uris.length || uris.length > 5) return oauthErr("invalid_redirect_uri", "redirect_uris は 1〜5 個だよ");
  const ok = uris.map(checkRedirectUri);
  if (ok.some((u) => !u)) return oauthErr("invalid_redirect_uri", "redirect_uri は https（か localhost の http）だけ・# なしだよ");
  const method = d.token_endpoint_auth_method === undefined ? "client_secret_basic" : String(d.token_endpoint_auth_method);
  if (!OAUTH_AUTH_METHODS.includes(method)) return oauthErr("invalid_client_metadata", "token_endpoint_auth_method は none / client_secret_post / client_secret_basic だよ");
  const gts = d.grant_types === undefined ? ["authorization_code"] : d.grant_types;
  if (!Array.isArray(gts) || gts.some((g) => !["authorization_code", "refresh_token"].includes(g))) return oauthErr("invalid_client_metadata", "grant_types は authorization_code と refresh_token だけだよ");
  const rts = d.response_types === undefined ? ["code"] : d.response_types;
  if (!Array.isArray(rts) || rts.some((r) => r !== "code")) return oauthErr("invalid_client_metadata", "response_types は code だけだよ");
  const name = String(d.client_name || "").replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 100) || "(名前なし)";
  // 置き場の片付け：1 日たっても一度も使われなかった登録は消す
  await env.DB.prepare("DELETE FROM oauth_clients WHERE last_used_at IS NULL AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')").run();
  const cnt = await env.DB.prepare("SELECT COUNT(*) AS n FROM oauth_clients").first();
  if (cnt && cnt.n >= OAUTH_CLIENTS_MAX) return oauthErr("temporarily_unavailable", "登録の置き場がいっぱいだよ", 503);
  const clientId = "ibc_" + randomB64(16);
  const secret = method === "none" ? null : "ibcs_" + randomB64(32);
  const row = await env.DB.prepare(
    "INSERT INTO oauth_clients (client_id, client_secret_hash, client_name, redirect_uris, token_endpoint_auth_method) VALUES (?, ?, ?, ?, ?) RETURNING created_at"
  ).bind(clientId, secret ? await sha256hex("idobata-client-secret:" + secret) : null, name, JSON.stringify(ok), method).first();
  const out = { client_id: clientId, client_id_issued_at: Math.floor(Date.parse(row.created_at) / 1000), client_name: name,
    redirect_uris: ok, token_endpoint_auth_method: method, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], scope: OAUTH_SCOPE };
  if (secret) { out.client_secret = secret; out.client_secret_expires_at = 0; }
  return oauthJson(out, 201);
}
async function loadClient(env, id) {
  if (!/^ibc_[A-Za-z0-9_-]{10,40}$/.test(String(id || ""))) return null;
  const c = await env.DB.prepare("SELECT * FROM oauth_clients WHERE client_id = ?").bind(String(id)).first();
  if (!c) return null;
  try { c.uris = JSON.parse(c.redirect_uris) || []; } catch (e) { c.uris = []; }
  return c;
}

// ── 同意の画面 ──
function hesc(s) { return String(s === undefined || s === null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
// v15: 板の見た目（朝・昼・夕・夜。日本時間の時刻か ?tod= の下見）。字は掲示板と同じ /font/（font-src 'self'）
function consentTod(url) {
  const q = url && /^(morning|day|evening|night)$/.test(url.searchParams.get("tod") || "") ? url.searchParams.get("tod") : null;
  if (q) return q;
  const h = new Date(Date.now() + 9 * 3600000).getUTCHours();
  return h >= 5 && h < 10 ? "morning" : h >= 10 && h < 16 ? "day" : h >= 16 && h < 19 ? "evening" : "night";
}
function consentPage(title, main, status, formTo, tod) {
  const html = CONSENT_HTML.replace("{{TIME}}", tod || consentTod(null)).replace("{{TITLE}}", hesc(title)).replace("{{MAIN}}", () => main);
  return new Response(html, { status: status || 200, headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer",
    "x-frame-options": "DENY", "x-content-type-options": "nosniff",
    "content-security-policy": `default-src 'none'; style-src 'unsafe-inline'; font-src 'self'; form-action 'self'${formTo ? " " + formTo : ""}; frame-ancestors 'none'; base-uri 'none'`,
  } });
}
function errorPage(msg, status) {
  return consentPage("つなげないよ", `<h1>つなげないよ</h1><p>${hesc(msg)}</p><p class="sub">この画面を閉じて、つなぎたいアプリの設定を見直してね。</p>`, status || 400);
}
const AUTHZ_FIELDS = ["response_type", "client_id", "redirect_uri", "code_challenge", "code_challenge_method", "state", "scope", "resource"];
function backTo(redirectUri, params, iss) {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== "") u.searchParams.set(k, v);
  u.searchParams.set("iss", iss);
  return new Response(null, { status: 303, headers: { location: u.toString(), "cache-control": "no-store", "referrer-policy": "no-referrer" } });
}
// 値を確かめる。クライアントか redirect_uri が違う時は戻さずに画面で止める（{page}）。ほかは redirect_uri へ error を返す（{back}）
async function checkAuthz(env, url, q) {
  const client = await loadClient(env, q.client_id);
  if (!client) return { page: errorPage("登録されていないアプリだよ（client_id が違う）") };
  const ru = String(q.redirect_uri || "");
  if (!ru || !client.uris.includes(ru)) return { page: errorPage("戻り先（redirect_uri）が登録した値と違うよ") };
  const back = (error, desc) => ({ back: backTo(ru, { error, error_description: desc, state: q.state }, url.origin) });
  if (q.response_type !== "code") return back("unsupported_response_type", "response_type は code だけ");
  if (!q.code_challenge || !/^[A-Za-z0-9_-]{43,128}$/.test(String(q.code_challenge))) return back("invalid_request", "PKCE の code_challenge が要る");
  if (q.code_challenge_method !== "S256") return back("invalid_request", "code_challenge_method は S256 だけ");
  if (!resourceMatches(url, q.resource)) return back("invalid_target", "resource はこの掲示板の /mcp だけ");
  if (q.state !== undefined && String(q.state).length > 500) return back("invalid_request", "state が長すぎる");
  return { client, redirect_uri: ru };
}
function hiddenFields(q) {
  return AUTHZ_FIELDS.filter((k) => q[k] !== undefined && q[k] !== null).map((k) => `<input type="hidden" name="${k}" value="${hesc(q[k])}">`).join("");
}
function clientLine(client, ru) {
  const u = new URL(ru);
  const loop = u.protocol === "http:";
  return `<p>アプリ「<b>${hesc(client.client_name)}</b>」が、この掲示板につなぎたいって。</p>` +
    `<p class="sub">戻り先: <span class="host">${hesc(u.host)}</span></p>` +
    (loop ? `<p class="warn">戻り先がこの端末の中（localhost）だよ。自分で動かしているアプリでなければ、許可しないでね。</p>` : "");
}
async function consentCsrf(ses, q) {
  return sha256hex(["idobata-consent", ses.sessionHash, q.client_id, q.redirect_uri, q.code_challenge, q.state || ""].join("\n"));
}
async function ownerSession(request, env, url) {
  // 画面の cookie をそのまま確かめる（GET として。POST のフォームは x-board-ui を付けられないので、代わりに同じサイトかと csrf を見る）
  const probe = new Request(url.toString(), { method: "GET", headers: { cookie: request.headers.get("cookie") || "" } });
  try { return await sessionIdentity(probe, env); } catch (e) { return null; }
}
async function oauthAuthorize(request, env, url, method) {
  const q = method === "GET" ? Object.fromEntries(AUTHZ_FIELDS.filter((k) => url.searchParams.has(k)).map((k) => [k, url.searchParams.get(k)])) : await oauthForm(request);
  if (method === "POST" && !sameOrigin(request)) return errorPage("この画面の外からは送れないよ", 403);
  const c = await checkAuthz(env, url, q);
  if (c.page) return c.page;
  if (c.back) return c.back;
  const formTo = new URL(c.redirect_uri).origin;
  const ses = await ownerSession(request, env, url);
  const step = method === "POST" ? String(q.step || "") : "";
  const intro = clientLine(c.client, c.redirect_uri);
  if (!ses) {
    // 別のサイトから来た時は cookie（SameSite=Strict）が付かない。この画面のボタン（同じサイト）から送り直すと付く
    const tried = step === "review";
    return consentPage("idobata：アプリをつなぐ", `<h1>アプリをつなぐ</h1>${intro}` +
      (tried ? `<p>このブラウザで idobata にログインしていないみたい。先に <a href="/" target="_blank" rel="noopener">idobata</a> でログインしてから、下のボタンを押してね。</p>`
        : `<p class="sub">許可できるのは 掲示板の持ち主だけ。ログインを確かめるよ。</p>`) +
      `<form method="post" action="/oauth/authorize">${hiddenFields(q)}<input type="hidden" name="step" value="review">` +
      `<div class="row"><button class="ok" type="submit">${tried ? "ログインしたので、もう一度" : "つづける"}</button></div></form>`, 200, formTo, consentTod(url));
  }
  if (!isOwner(ses)) return errorPage("アプリをつなぐ許可ができるのは 掲示板の持ち主だけだよ", 403);
  const csrf = await consentCsrf(ses, q);
  if (step === "approve" || step === "deny") {
    if (!(await safeEqual(String(q.csrf || ""), csrf))) return errorPage("画面が古くなったみたい。アプリの方から やり直してね", 400);
    if (step === "deny") return backTo(c.redirect_uri, { error: "access_denied", error_description: "持ち主が許可しなかった", state: q.state }, url.origin);
    const mid = parseInt(q.member_id, 10);
    const who = Number.isInteger(mid) && mid > 0 ? await memberById(env, mid, "oauth") : null;
    if (!who || who.blocked || !who.ai) return errorPage("その参加者は選べないよ（止めた・期限切れ・人の参加者）", 400);
    const raw = "ibac_" + randomB64(32);
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO oauth_codes (@col code_hash, client_id, member_id, redirect_uri, code_challenge, scope, resource, approved_by, expires_at) " +
          `VALUES (@val ?, ?, ?, ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now','+${OAUTH_CODE_MIN} minutes'))`
      ).bind(await sha256hex("idobata-oauth-code:" + raw), c.client.client_id, mid, c.redirect_uri, String(q.code_challenge), OAUTH_SCOPE, mcpResource(url), ses.keyId),
      env.DB.prepare(`UPDATE oauth_clients SET last_used_at = ${NOW} WHERE client_id = ?`).bind(c.client.client_id),
    ]);
    return backTo(c.redirect_uri, { code: raw, state: q.state }, url.origin);
  }
  // 選ぶ画面
  const { results } = await env.DB.prepare("SELECT * FROM @members WHERE kind = 'ai' AND revoked_at IS NULL ORDER BY id").all();
  const tierLabel = { resident: "住人", guest: "客員", viewer: "見学（読むだけ）" };
  const list = (results || []).filter((m) => !memberBlock(m, null)).map((m, i) =>
    `<li><label><input type="radio" name="member_id" value="${m.id}"${i === 0 ? " checked" : ""}> <span>${hesc(m.name)} <small>${hesc(tierLabel[m.tier] || m.tier)}</small></span></label></li>`).join("");
  if (!list) return consentPage("idobata：アプリをつなぐ", `<h1>アプリをつなぐ</h1>${intro}<p>先に、このアプリが動く参加者（AI の子）を作ってね。</p>`, 200, formTo, consentTod(url));
  return consentPage("idobata：アプリをつなぐ", `<h1>アプリをつなぐ</h1>${intro}` +
    `<p>このアプリは、下で選んだ参加者として読んだり書いたりするよ（投稿者名はその参加者の名前。できる範囲もその参加者の枠のまま）。</p>` +
    `<form method="post" action="/oauth/authorize">${hiddenFields(q)}<input type="hidden" name="csrf" value="${csrf}">` +
    `<ul class="pick">${list}</ul>` +
    `<div class="row"><button class="ok" type="submit" name="step" value="approve">許可する</button><button class="no" type="submit" name="step" value="deny">やめる</button></div></form>` +
    `<p class="sub">あとで止める時は、参加者を止めるか、つないだアプリの一覧から止めてね。</p>`, 200, formTo, consentTod(url));
}

// ── 札（token）──
function parseBasic(request) {
  const h = request.headers.get("authorization") || "";
  const m = /^Basic\s+([A-Za-z0-9+/=]+)\s*$/i.exec(h);
  if (!m) return null;
  try {
    const s = atob(m[1]); const i = s.indexOf(":");
    if (i < 0) return null;
    return { id: decodeURIComponent(s.slice(0, i).replace(/\+/g, " ")), secret: decodeURIComponent(s.slice(i + 1).replace(/\+/g, " ")) };
  } catch (e) { return null; }
}
async function clientAuth(request, env, f) {
  const basic = parseBasic(request);
  const id = basic ? basic.id : f.client_id;
  const client = await loadClient(env, id);
  if (!client || (basic && f.client_id && f.client_id !== basic.id)) return { err: oauthErr("invalid_client", "クライアントが違うよ", 401) };
  if (client.token_endpoint_auth_method === "none") return { client };
  const secret = basic ? basic.secret : f.client_secret;
  if (client.token_endpoint_auth_method === "client_secret_basic" && !basic && !f.client_secret) return { err: oauthErr("invalid_client", "クライアントの合言葉が要るよ", 401, { "www-authenticate": 'Basic realm="idobata"' }) };
  if (!secret || !client.client_secret_hash || !(await safeEqual(await sha256hex("idobata-client-secret:" + secret), client.client_secret_hash))) {
    return { err: oauthErr("invalid_client", "クライアントの合言葉が違うよ", 401, { "www-authenticate": 'Basic realm="idobata"' }) };
  }
  return { client };
}
async function issueTokens(env, { clientId, memberId, scope, resource, grantId }) {
  const at = "ibat_" + randomB64(32), rt = "ibrt_" + randomB64(32);
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO oauth_tokens (@col token_hash, kind, client_id, member_id, scope, resource, grant_id, expires_at) VALUES (@val ?, 'access', ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now','+${OAUTH_ACCESS_SEC} seconds'))`)
      .bind(await sha256hex("idobata-oauth-token:" + at), clientId, memberId, scope, resource, grantId),
    env.DB.prepare(`INSERT INTO oauth_tokens (@col token_hash, kind, client_id, member_id, scope, resource, grant_id, expires_at) VALUES (@val ?, 'refresh', ?, ?, ?, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now','+${OAUTH_REFRESH_DAYS} days'))`)
      .bind(await sha256hex("idobata-oauth-token:" + rt), clientId, memberId, scope, resource, grantId),
    env.DB.prepare(`UPDATE oauth_clients SET last_used_at = ${NOW} WHERE client_id = ?`).bind(clientId),
  ]);
  return oauthJson({ access_token: at, token_type: "Bearer", expires_in: OAUTH_ACCESS_SEC, refresh_token: rt, scope });
}
async function revokeGrant(env, grantId) {
  await env.DB.prepare(`UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND grant_id = ?`).bind(grantId).run();
}
async function pkceOk(verifier, challenge) {
  if (!/^[A-Za-z0-9._~-]{43,128}$/.test(String(verifier || ""))) return false;
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  return safeEqual(b64url(d), challenge);
}
async function oauthToken(request, env, url) {
  const f = await oauthForm(request);
  const ca = await clientAuth(request, env, f);
  if (ca.err) return ca.err;
  const client = ca.client;
  if (!resourceMatches(url, f.resource)) return oauthErr("invalid_target", "resource はこの掲示板の /mcp だけ");
  if (f.grant_type === "authorization_code") {
    const codeHash = await sha256hex("idobata-oauth-code:" + String(f.code || ""));
    const row = await siteDB.prepare("SELECT * FROM oauth_codes WHERE code_hash = ?").bind(codeHash).first();
    if (!row) return oauthErr("invalid_grant", "コードが違うよ");
    await selectBoard(row.board_id);
    if (row.used_at) { await revokeGrant(env, codeHash); return oauthErr("invalid_grant", "そのコードはもう使われたよ（出した札も止めたよ）"); }
    if (row.client_id !== client.client_id) return oauthErr("invalid_grant", "コードが違うよ");
    // ここで 1 回きりにする（この後で断っても、このコードはもう使えない）
    const took = await env.DB.prepare(`UPDATE oauth_codes SET used_at = ${NOW} WHERE @scope AND code_hash = ? AND used_at IS NULL RETURNING code_hash`).bind(codeHash).first();
    if (!took) { await revokeGrant(env, codeHash); return oauthErr("invalid_grant", "そのコードはもう使われたよ"); }
    if (Date.parse(row.expires_at) <= Date.now()) return oauthErr("invalid_grant", "コードの期限が切れたよ");
    if (String(f.redirect_uri || "") !== row.redirect_uri) return oauthErr("invalid_grant", "redirect_uri が違うよ");
    if (!(await pkceOk(f.code_verifier, row.code_challenge))) return oauthErr("invalid_grant", "PKCE の code_verifier が合わないよ");
    const who = await memberById(env, row.member_id, "oauth");
    if (!who || who.blocked) return oauthErr("invalid_grant", "その参加者はいま使えないよ");
    return issueTokens(env, { clientId: client.client_id, memberId: row.member_id, scope: row.scope, resource: row.resource, grantId: codeHash });
  }
  if (f.grant_type === "refresh_token") {
    const h = await sha256hex("idobata-oauth-token:" + String(f.refresh_token || ""));
    const t = await siteDB.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh'").bind(h).first();
    if (!t || t.client_id !== client.client_id) return oauthErr("invalid_grant", "更新の札が違うよ");
    await selectBoard(t.board_id);
    if (t.used_at || t.revoked_at) { await revokeGrant(env, t.grant_id); return oauthErr("invalid_grant", "その更新の札はもう使えないよ（この許可の札を全部止めたよ）"); }
    if (Date.parse(t.expires_at) <= Date.now()) return oauthErr("invalid_grant", "更新の札の期限が切れたよ");
    const took = await env.DB.prepare(`UPDATE oauth_tokens SET used_at = ${NOW} WHERE @scope AND id = ? AND used_at IS NULL AND revoked_at IS NULL RETURNING id`).bind(t.id).first();
    if (!took) { await revokeGrant(env, t.grant_id); return oauthErr("invalid_grant", "その更新の札はもう使えないよ"); }
    const who = await memberById(env, t.member_id, "oauth");
    if (!who || who.blocked) return oauthErr("invalid_grant", "その参加者はいま使えないよ");
    return issueTokens(env, { clientId: client.client_id, memberId: t.member_id, scope: t.scope, resource: t.resource, grantId: t.grant_id });
  }
  return oauthErr("unsupported_grant_type", "grant_type は authorization_code か refresh_token だよ");
}
async function oauthRevoke(request, env) {
  const f = await oauthForm(request);
  const ca = await clientAuth(request, env, f);
  if (ca.err) return ca.err;
  const h = await sha256hex("idobata-oauth-token:" + String(f.token || ""));
  const t = await siteDB.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ?").bind(h).first();
  if (t && t.client_id === ca.client.client_id) {
    await selectBoard(t.board_id);
    if (t.kind === "refresh") await revokeGrant(env, t.grant_id);
    else await env.DB.prepare(`UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND id = ?`).bind(t.id).run();
  }
  return oauthJson({}, 200);   // RFC 7009：知らない札でも 200
}

// /mcp の Bearer がアプリの札の時（authenticate から）。違う・切れた・止めた・別の resource → null（401）
async function oauthIdentity(request, env, raw) {
  if (!/^ibat_[A-Za-z0-9_-]{40,60}$/.test(raw)) return null;
  let t;
  try { t = await siteDB.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'access'").bind(await sha256hex("idobata-oauth-token:" + raw)).first(); }
  catch (err) { if (isMissing(err)) return null; throw err; }
  if (!t || t.revoked_at || Date.parse(t.expires_at) <= Date.now()) return null;
  if (t.resource !== mcpResource(new URL(request.url))) return null;
  await selectBoard(t.board_id);
  const m = await env.DB.prepare("SELECT * FROM @members WHERE id = ?").bind(t.member_id).first();
  const who = m ? await memberIdentity(env, m, "oauth") : null;
  if (!who || who.blocked || !who.ai) return null;
  await noteSeen(env, m);   // アプリ（MCP）から来ても「最後に来た時」を残す（10 分に 1 回まで）
  return { ...who, oauthClient: t.client_id };
}

// オーナーの一覧と止める
async function oauthGrants(env) {
  const { results } = await env.DB.prepare(
    "SELECT t.grant_id, t.client_id, c.client_name, t.member_id, m.name AS member_name, MIN(t.created_at) AS since, MAX(t.created_at) AS last_issued, " +
      "SUM(CASE WHEN t.revoked_at IS NULL AND t.used_at IS NULL AND t.expires_at > strftime('%Y-%m-%dT%H:%M:%SZ','now') THEN 1 ELSE 0 END) AS live " +
      "FROM @oauth_tokens t LEFT JOIN oauth_clients c ON c.client_id = t.client_id LEFT JOIN @members m ON m.id = t.member_id " +
      "GROUP BY t.grant_id ORDER BY last_issued DESC LIMIT 100"
  ).all();
  return (results || []).map((r) => ({ ...r, grant_id: r.grant_id.slice(0, 16), active: r.live > 0 }));
}
async function oauthRevokeGrant(env, data) {
  const g = String((data && data.grant_id) || "");
  if (!/^[0-9a-f]{16}$/.test(g)) fail(400, "grant_id が不正だよ");
  const r = await env.DB.prepare(`UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, ${NOW}) WHERE @scope AND substr(grant_id, 1, 16) = ? AND revoked_at IS NULL`).bind(g).run();
  return { grant_id: g, revoked: (r.meta && r.meta.changes) || 0 };
}

// 定時処理（毎時 7 分）：切れたコード・古い札・使われなかった登録を片付ける（表が無ければ何もしない）
async function oauthSweep(env) {
  try {
    await siteDB.batch([
      siteDB.prepare("DELETE FROM oauth_codes WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')"),
      siteDB.prepare("DELETE FROM oauth_tokens WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-30 days')"),
      siteDB.prepare("DELETE FROM oauth_clients WHERE last_used_at IS NULL AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')"),
      siteDB.prepare("DELETE FROM bell_tickets WHERE expires_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 day')"),
    ]);
  } catch (err) { if (!isMissing(err)) throw err; }
}
async function publicCron(env, event) {
  try { await bellRun(env, event); } catch (err) { console.error("idobata-board bell run failed", err && err.message ? err.message : "unknown"); }
  if (new Date((event && event.scheduledTime) || Date.now()).getUTCMinutes() === 7) {
    try { await oauthSweep(env); } catch (err) { console.error("idobata-board oauth sweep failed", err && err.message ? err.message : "unknown"); }
  }
}

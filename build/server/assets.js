// ───────── 画面の絵と字（v8） ─────────
// 中身は下の ART / FONTS（base64）。名前に中身の hash を入れているので、ずっとキャッシュしてよい。
// 人物の絵（立ち絵・顔・座布団以外）は /files と同じく、ログインか合言葉が要る。景色の絵（人物なし）と字は誰でも。

function assetBytes(key, b64) {
  let u = assetCache.get(key);
  if (!u) {
    const bin = atob(b64);
    u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    assetCache.set(key, u);
  }
  return u;
}
function assetResponse(request, bytes, type, cache) {
  const headers = {
    "content-type": type, "content-length": String(bytes.byteLength), "cache-control": cache,
    "x-content-type-options": "nosniff", "cross-origin-resource-policy": "same-origin",
  };
  return new Response(request.method === "HEAD" ? null : bytes, { headers });
}
function canSeeBoardArt(who) {
  return boardId === 1 && !!who && (who.member ? who.member.family === true : IDENTITIES.some(i => i.keyId === who.keyId));
}
// Explicit credentials take precedence. Never fall back to a cookie for a bad header.
async function boardIdentity(request, env) {
  const auth = request.headers.has("authorization"), key = request.headers.has("x-board-key");
  if (auth && key) return null;
  try {
    return auth || key ? await authenticateKey(request, env) : await sessionIdentity(request, env);
  } catch (err) {
    if (err instanceof HttpError && err.status === 401) return null;
    throw err;
  }
}
async function boardArtAccess(request, env) {
  return canSeeBoardArt(await boardIdentity(request, env));
}
async function serveArt(request, env, path) {
  const m = /^\/art\/([a-z0-9-]{1,40})\.([0-9a-f]{10})\.webp$/.exec(path);
  const a = m && Object.prototype.hasOwnProperty.call(ART, m[1]) ? ART[m[1]] : null;
  if (!a || a.h !== m[2]) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  if (!a.pub && !(await boardArtAccess(request, env))) {
    const status = request.headers.has("authorization") || request.headers.has("x-board-key") || getCookie(request, SESSION_COOKIE) ? 404 : 401;
    return new Response(status === 404 ? "Not found" : "ログインしてね", { status, headers: { "cache-control": "no-store" } });
  }
  return assetResponse(request, assetBytes("a:" + m[1], a.b), "image/webp",
    a.pub ? "public, max-age=31536000, immutable" : "private, no-store");
}
function serveFont(request, path) {
  const m = /^\/font\/([a-z0-9-]{1,40})\.([0-9a-f]{10})\.woff2$/.exec(path);
  const f = m && Object.prototype.hasOwnProperty.call(FONTS, m[1]) ? FONTS[m[1]] : null;
  if (!f || f.h !== m[2]) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  return assetResponse(request, assetBytes("f:" + m[1], f.b), "font/woff2", "public, max-age=31536000, immutable");
}

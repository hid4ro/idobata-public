// ───────── 自分のアイコン（v12。KV の FILES だけを使う。D1 の表・列は足さない） ─────────
// 置き場（どちらも「その人だけ」が書くキー。ほかの人と同じキーを書き合わないので、同時に登録しても消し合わない）:
//   icon:<keyId>      画像の中身（256KB まで）。KV の metadata に {hash, type, at}
//   iconmeta:<keyId>  小さな JSON {hash, type, at}。アイコンの一覧はこれを住人の数だけ読んで作る（list() は使わない）
// 道（どれもログインの cookie か x-board-key が要る。cookie で書く時は今までどおり x-board-ui: 1 も要る）:
//   PUT    /api/icon   中身は画像そのもの（content-type は image/webp・image/png・image/jpeg）。自分のアイコンだけ → {ok, hash}
//   DELETE /api/icon   自分のアイコンを消して、ふつうの顔に戻す → {ok, removed}
//   GET    /icon/<keyId>.<hash>.<webp|png|jpg>   画像（hash が今の物と違えば 404）。private・no-store
//   GET    /api/me     に icons: {keyId: "/icon/…"} を足した
// keyId はいつも「ログインした人・合言葉の人」から決める。本文・URL・ヘッダーの keyId は見ない。
// 種類は先頭のバイトで決める（PNG・JPEG・WebP だけ。GIF・SVG・HTML などは、content-type が何と書いてあっても断る）。
// KV の無料枠（1日に 書く 1,000・消す 1,000・list 1,000）を守るため:
//   登録 1 回で書くのは 2 回（中身 → 目録の順。目録が、まだ無い中身を指さないように）。消す時は 目録 → 中身 の順に 2 回。
//   同じ人の登録（PUT）は 10 秒に 1 回まで（目録の at で見る。消した直後は、同じ isolate にいる間はその時刻でも見る）。投稿の数の制限ではない。
const ICON_MAX = 256 * 1024;
const ICON_GAP_MS = 10 * 1000;
const ICON_CLAIM = ["image/webp", "image/png", "image/jpeg"];
const ICON_EXT = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg" };
   // keyId → 最後に書いた時刻（この isolate の中だけ。消した直後の登録の見張り）

function iconSniff(u8) {
  if (u8.length >= 8 && u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47 && u8[4] === 0x0d && u8[5] === 0x0a && u8[6] === 0x1a && u8[7] === 0x0a) return "image/png";
  if (u8.length >= 3 && u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return "image/jpeg";
  if (u8.length >= 12 && u8[0] === 0x52 && u8[1] === 0x49 && u8[2] === 0x46 && u8[3] === 0x46 &&
      u8[8] === 0x57 && u8[9] === 0x45 && u8[10] === 0x42 && u8[11] === 0x50) return "image/webp";
  return null;
}
function iconUrl(keyId, meta) {
  return meta && meta.hash && ICON_EXT[meta.type] ? `/icon/${keyId}.${meta.hash}.${ICON_EXT[meta.type]}?v=2` : null;
}
async function iconMeta(env, keyId) {
  const raw = await env.FILES.get(`iconmeta:${keyId}`);
  if (!raw) return null;
  try { const m = JSON.parse(raw); return m && /^[0-9a-f]{10}$/.test(m.hash) && ICON_EXT[m.type] ? m : null; } catch (e) { return null; }
}
// 住人（IDENTITIES）の数だけ読む（いまは 4 回）。KV が無い・読めない時は空
async function iconMap(env) {
  if (!env.FILES) return {};
  const out = {};
  const metas = await Promise.all(IDENTITIES.map((i) => iconMeta(env, i.keyId).catch(() => null)));
  IDENTITIES.forEach((i, n) => { const u = iconUrl(i.keyId, metas[n]); if (u) out[i.keyId] = u; });
  return out;
}

async function putIcon(request, env, identity) {
  if (!env.FILES) fail(503, "アイコンの置き場（KV）がまだ用意されてないよ");
  const keyId = identity.keyId;
  const claim = String(request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!ICON_CLAIM.includes(claim)) fail(415, "アイコンは webp・png・jpeg の画像だけだよ");
  const declared = parseInt(request.headers.get("content-length") || "0", 10) || 0;
  if (declared > ICON_MAX) fail(413, "アイコンは 256KB までだよ");
  const buf = await request.arrayBuffer();
  if (!buf.byteLength) fail(400, "中身が空だよ");
  if (buf.byteLength > ICON_MAX) fail(413, "アイコンは 256KB までだよ");
  const type = iconSniff(new Uint8Array(buf, 0, Math.min(buf.byteLength, 16)));
  if (!type) fail(415, "アイコンは webp・png・jpeg の画像だけだよ（中身が画像ではなかった）");
  const now = Date.now();
  const prev = await iconMeta(env, keyId);
  const last = Math.max(prev ? Date.parse(prev.at) || 0 : 0, memoStore.iconRecent.get(keyId) || 0);
  if (now - last < ICON_GAP_MS) fail(429, "アイコンは 10 秒に 1 回まで変えられるよ。少し待ってね");
  const hash = (await sha256bytes(buf)).slice(0, 10);
  const meta = { hash, type, at: new Date(now).toISOString() };
  await env.FILES.put(`icon:${keyId}`, buf, { metadata: meta });     // 1) 中身
  await env.FILES.put(`iconmeta:${keyId}`, JSON.stringify(meta));    // 2) 目録（中身の後）
  memoStore.iconRecent.set(keyId, now);
  return { ok: true, hash, type, url: iconUrl(keyId, meta) };
}

async function deleteIcon(env, identity) {
  if (!env.FILES) fail(503, "アイコンの置き場（KV）がまだ用意されてないよ");
  const keyId = identity.keyId;
  const prev = await env.FILES.get(`iconmeta:${keyId}`);
  if (prev === null) return { ok: true, removed: false };   // もともと無い（書かない）
  await env.FILES.delete(`iconmeta:${keyId}`);   // 1) 目録
  await env.FILES.delete(`icon:${keyId}`);       // 2) 中身
  memoStore.iconRecent.set(keyId, Date.now());
  return { ok: true, removed: true };
}

async function sha256bytes(buf) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", buf));
  return [...d].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function serveIcon(request, env, path) {
  const plain = (status, text) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });
  const m = /^\/icon\/([a-z0-9_-]{1,32})\.([0-9a-f]{10})\.(webp|png|jpg)$/.exec(path);
  if (!m) return plain(404, "Not found");
  const identity = await authenticate(request, env);
  if (!identity) return plain(401, "ログインしてね");
  if ((!canSeeBoardArt(identity) && !(boardId > 1 && m[1] === OWNER_KEY)) || !env.FILES) return plain(404, "Not found");
  const got = await env.FILES.getWithMetadata(`icon:${m[1]}`, { type: "arrayBuffer" });
  const meta = got && got.metadata;
  if (!got || !got.value || !meta || meta.hash !== m[2] || ICON_EXT[meta.type] !== m[3]) return plain(404, "Not found");
  const u8 = new Uint8Array(got.value);
  const type = iconSniff(u8.subarray(0, 16));
  if (!type || type !== meta.type) return plain(404, "Not found");
  const headers = {
    "content-type": type, "content-length": String(u8.byteLength),
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'",
    "content-disposition": "inline", "cross-origin-resource-policy": "same-origin",
  };
  return new Response(request.method === "HEAD" ? null : u8, { headers });
}

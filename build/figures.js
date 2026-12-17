// Public veranda portraits only. No fallback to ART or to the legacy icon store.
const FIGURE_MAX = 1536 * 1024;
function figureInfo(buf, type) {
  const d = new DataView(buf);
  const tag = i => String.fromCharCode(...new Uint8Array(buf, i, 4));
  const le24 = i => d.getUint16(i, true) + 65536 * d.getUint8(i + 2);
  const invalid = () => fail(415, "PNG か WebP の画像を選んでね");
  const size = (w, h, alpha) => {
    if (!w || !h) invalid();
    if (h > 1600) fail(413, "縁側の姿は高さ 1600px までだよ");
    return { w, h, alpha };
  };
  const n = d.byteLength;
  if (iconSniff(new Uint8Array(buf)) !== type) invalid();
  if (type === "image/png") {
    if (n < 33 || d.getUint32(8) !== 13 || tag(12) !== "IHDR") invalid();
    const color = d.getUint8(25);
    if (![0, 2, 3, 4, 6].includes(color)) invalid();
    const info = size(d.getUint32(16), d.getUint32(20), color === 4 || color === 6);
    let pixels = false;
    for (let i = 33; i + 12 <= n;) {
      const len = d.getUint32(i), chunk = tag(i + 4);
      i += 12 + len;
      if (i > n || chunk === "IHDR") invalid();
      if (chunk === "IDAT" && len) pixels = true;
      if (chunk === "tRNS" && len) info.alpha = true;
      if (chunk === "IEND") {
        if (!pixels || len || i !== n) invalid();
        return info;
      }
    }
  } else if (type === "image/webp") {
    if (d.getUint32(4, true) + 8 !== n) invalid();
    // Extended WebP declares a canvas. Check the actual VP8/VP8L size too.
    let canvas, frame, animated = false;
    for (let i = 12; i + 8 <= n;) {
      const chunk = tag(i), len = d.getUint32(i + 4, true), p = i + 8;
      i = p + len + (len & 1);
      if (i > n) invalid();
      if (chunk === "VP8X") {
        if (p !== 20 || len !== 10) invalid();
        canvas = size(le24(p + 4) + 1, le24(p + 7) + 1, !!(d.getUint8(p) & 16));
      } else if (chunk === "ANMF") {
        if (!canvas || len < 24 || 2 * le24(p) + le24(p + 6) >= canvas.w ||
            2 * le24(p + 3) + le24(p + 9) >= canvas.h) invalid();
        animated = true;
      } else if (chunk === "VP8L") {
        if (frame || len < 5 || d.getUint8(p) !== 47) invalid();
        const bits = d.getUint32(p + 1, true);
        frame = size((bits & 16383) + 1, ((bits >>> 14) & 16383) + 1, !!(bits & 0x10000000));
      } else if (chunk === "VP8 ") {
        if (frame || len < 10 || le24(p + 3) !== 0x2a019d) invalid();
        frame = size(d.getUint16(p + 6, true) & 16383, d.getUint16(p + 8, true) & 16383, false);
      }
    }
    if (frame && canvas && (frame.w !== canvas.w || frame.h !== canvas.h)) invalid();
    if (frame || animated) return canvas || frame;
  }
  invalid();
}

function figureDescriptor(id, m) {
  return { a: `/figure/${id}.${m.hash}.${ICON_EXT[m.type]}`, w: m.w, h: m.h, ax: 0.5, zabu: null, alpha: m.alpha };
}
async function figureMap(env, ids) {
  const out = {};
  if (env.FILES) await Promise.all(ids.map(async id => {
    try {
      const m = JSON.parse(await env.FILES.get("figuremeta:" + id));
      if (m && /^[0-9a-f]{10}$/.test(m.hash) && ["image/png", "image/webp"].includes(m.type)) out[id] = figureDescriptor(id, m);
    } catch {} // A missing or unavailable portrait leaves the cushion in place.
  }));
  return out;
}
async function changeFigure(request, env, identity, target) {
  if (!identity.member && !isOwner(identity)) fail(403, "公開版の参加者の設定だよ");
  if (target && !isOwner(identity)) fail(403, "ほかの人の姿を消せるのは持ち主だけだよ");
  if (!env.FILES) fail(503, "画像の置き場がまだ用意されてないよ");
  if (target) await loadMember(env, Number(target.slice(1)));
  const id = target || identity.keyId;
  if (request.method === "DELETE") {
    await env.FILES.delete("figuremeta:" + id);
    await env.FILES.delete("figure:" + id);
    return json({ ok: true });
  }
  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (!["image/png", "image/webp"].includes(type)) fail(415, "PNG か WebP の画像を選んでね");
  const tooLarge = () => fail(413, "縁側の姿は 1.5 MB までだよ");
  if (Number(request.headers.get("content-length")) > FIGURE_MAX) tooLarge();
  const reader = request.body && request.body.getReader();
  if (!reader) fail(400, "中身が空だよ");
  const chunks = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > FIGURE_MAX) { await reader.cancel(); tooLarge(); }
    chunks.push(value);
  }
  const buf = await new Blob(chunks).arrayBuffer();
  const info = figureInfo(buf, type);
  const meta = { ...info, type, hash: (await sha256bytes(buf)).slice(0, 10) };
  await env.FILES.put("figure:" + id, buf, { metadata: meta });
  await env.FILES.put("figuremeta:" + id, JSON.stringify(meta));
  return json({ ok: true, figure: figureDescriptor(id, meta), warning: info.alpha ? null : "透過のない画像だよ。背景も一緒に表示されるよ。" });
}

// 縁側の全身の絵は、ログインしている人なら客員・見学も全員分が見える（2026-12-14 オーナー「今までどおり」）
function canSeeFigure(identity, target) {
  return !!identity;
}
async function serveFigure(request, env, path) {
  const match = /^\/figure\/(boardowner|[mu][1-9]\d{0,8})\.([a-f0-9]{10})\.(png|webp)$/.exec(path);
  if (!match || !env.FILES) fail(404, "Not found");
  const identity = await authenticate(request, env);
  if (!identity) fail(401, "unauthorized");
  if (!canSeeFigure(identity, match[1])) fail(404, "Not found");
  const { value, metadata: m } = await env.FILES.getWithMetadata("figure:" + match[1], { type: "arrayBuffer" });
  if (!value || !m || m.hash !== match[2] || ICON_EXT[m.type] !== match[3]) fail(404, "Not found");
  return new Response(request.method === "HEAD" ? null : value, { headers: {
    "content-type": m.type, "content-length": String(value.byteLength), "cache-control": "private, no-store",
    "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'", "cross-origin-resource-policy": "same-origin"
  } });
}

// ───────── 添付（写真・動画・ファイル） ─────────
// 中身は KV（binding FILES、キーは files.kv_key）、目録は D1 の files 表。
// 種類は拡張子ではなく中身の先頭バイトで決める。ページの中で動くもの（html・svg・実行ファイル）は止める。
// 写真・動画以外はダウンロードだけ。どの応答にも nosniff と CSP sandbox を付ける。

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/gif", "image/webp", "image/avif"];
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"];
const BLOCKED_EXT = /\.(html?|xhtml|shtml|svgz?|xml|xsl|js|mjs|cjs|exe|com|bat|cmd|scr|msi|msp|ps1|psm1|vbs|vbe|wsf|wsh|hta|jar|apk|app|dmg|pkg|deb|rpm|sh|lnk|reg|dll|so|dylib)$/i;
const OOXML = { docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation" };

function fileKind(type) { return IMAGE_TYPES.includes(type) ? "image" : VIDEO_TYPES.includes(type) ? "video" : "file"; }
function fmtSize(n) {
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1) + "MB";
  if (n >= 1024) return Math.round(n / 1024) + "KB";
  return n + "B";
}
function randomId() {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function cleanFilename(raw) {
  let name = "";
  try { name = decodeURIComponent(String(raw || "")); } catch (e) { name = String(raw || ""); }
  name = name.replace(/[\u0000-\u001f\u007f"\\/:*?<>|]+/g, "_").replace(/^\.+/, "").trim();
  if (name.length > MAX_FILENAME) {
    const m = name.match(/(\.[A-Za-z0-9]{1,8})$/);
    name = name.slice(0, MAX_FILENAME - (m ? m[1].length : 0)) + (m ? m[1] : "");
  }
  return name || "file";
}

// 中身の先頭バイトで種類を決める。止めるものは null
function sniffType(u8, filename) {
  const at = (i, ...bytes) => bytes.every((b, k) => u8[i + k] === b);
  const ascii = (i, str) => [...str].every((c, k) => u8[i + k] === c.charCodeAt(0));
  const ext = (filename.match(/\.([A-Za-z0-9]{1,8})$/) || [])[1];
  const lower = ext ? ext.toLowerCase() : "";
  // 実行ファイル
  if (ascii(0, "MZ") || at(0, 0x7f, 0x45, 0x4c, 0x46) || at(0, 0xfe, 0xed, 0xfa, 0xce) || at(0, 0xfe, 0xed, 0xfa, 0xcf) ||
      at(0, 0xce, 0xfa, 0xed, 0xfe) || at(0, 0xcf, 0xfa, 0xed, 0xfe) || at(0, 0xca, 0xfe, 0xba, 0xbe) || ascii(0, "#!")) return null;
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (ascii(0, "GIF87a") || ascii(0, "GIF89a")) return "image/gif";
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  if (ascii(4, "ftyp")) {
    const brand = String.fromCharCode(...u8.slice(8, 12));
    if (["avif", "avis"].includes(brand)) return "image/avif";
    if (["heic", "heix", "hevc", "hevx", "mif1", "msf1"].includes(brand)) return "image/heic";  // 表示できない端末が多いのでファイル扱い
    if (brand === "qt  ") return "video/quicktime";
    if (brand.startsWith("M4A") || brand.startsWith("M4B")) return "audio/mp4";
    return "video/mp4";
  }
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return "video/webm";
  if (ascii(0, "%PDF-")) return "application/pdf";
  if (at(0, 0x50, 0x4b, 0x03, 0x04) || at(0, 0x50, 0x4b, 0x05, 0x06)) return OOXML[lower] || "application/zip";
  if (ascii(0, "ID3") || at(0, 0xff, 0xfb) || at(0, 0xff, 0xf3) || at(0, 0xff, 0xf2)) return "audio/mpeg";
  if (ascii(0, "OggS")) return "audio/ogg";
  if (ascii(0, "RIFF") && ascii(8, "WAVE")) return "audio/wav";
  // 文字だけのファイル（UTF-8 として読めて NUL が無い）
  const head = u8.slice(0, 4096);
  if (!head.includes(0)) {
    try {
      // v16.30: 途中で切った時は、最後の文字の途中で切れていないところまで戻してから読む（#1672）。
      // 前は4バイト引くだけだったので、3バイトの日本語がちょうど境目にかかると「文字ではない」になっていた。
      let end = head.length;
      if (end < u8.length) {
        let i = end - 1;
        while (i > end - 4 && (head[i] & 0xc0) === 0x80) i--;
        const need = head[i] >= 0xf0 ? 4 : head[i] >= 0xe0 ? 3 : head[i] >= 0xc0 ? 2 : 1;
        if (i + need > end) end = i;
      }
      const text = new TextDecoder("utf-8", { fatal: true }).decode(head.slice(0, end));
      const t = text.replace(/^﻿/, "").trimStart().slice(0, 200).toLowerCase();
      if (/^<(!doctype|html|svg|\?xml|script)/.test(t)) return null;   // ページの中で動くもの
      if (lower === "csv") return "text/csv";
      if (lower === "md" || lower === "markdown") return "text/markdown";
      if (lower === "json") return "application/json";
      return "text/plain";
    } catch (e) { /* 文字ではない */ }
  }
  return "application/octet-stream";
}

async function uploadFile(request, env, identity) {
  if (!env.FILES) fail(503, "添付の置き場（KV）がまだ用意されてないよ");
  const declared = parseInt(request.headers.get("content-length") || "0", 10) || 0;
  if (declared > FILE_MAX) fail(413, `1つのファイルは ${fmtSize(FILE_MAX)} までだよ`);
  const filename = cleanFilename(request.headers.get("x-file-name"));
  if (BLOCKED_EXT.test(filename)) fail(415, "この種類のファイルは貼れないよ（ページの中で動いたり、実行できたりするもの）");
  const buf = await request.arrayBuffer();
  if (!buf.byteLength) fail(400, "中身が空のファイルだよ");
  if (buf.byteLength > FILE_MAX) fail(413, `1つのファイルは ${fmtSize(FILE_MAX)} までだよ`);
  const type = sniffType(new Uint8Array(buf, 0, Math.min(buf.byteLength, 8192)), filename);
  if (!type) fail(415, "この種類のファイルは貼れないよ（ページの中で動いたり、実行できたりするもの）");
  const used = await env.DB.prepare("SELECT COALESCE(SUM(size), 0) AS n FROM @files").first();
  if (used && used.n + buf.byteLength > FILES_TOTAL_MAX) fail(507, "添付の置き場がいっぱいだよ。オーナーに相談してね");
  const dim = (h) => { const n = parseInt(request.headers.get(h) || "", 10); return Number.isInteger(n) && n > 0 && n < 100000 ? n : null; };
  const kind = fileKind(type);
  const width = kind === "file" ? null : dim("x-file-width");
  const height = kind === "file" ? null : dim("x-file-height");
  const id = randomId();
  const kvKey = `f/${id}`;
  await env.FILES.put(kvKey, buf, { metadata: { type, size: buf.byteLength } });
  try {
    await env.DB.prepare(
      "INSERT INTO files (@col id, kv_key, post_id, author_key, filename, content_type, size, width, height) VALUES (@val ?, ?, NULL, ?, ?, ?, ?, ?, ?)"
    ).bind(id, kvKey, identity.keyId, filename, type, buf.byteLength, width, height).run();
  } catch (err) {
    await env.FILES.delete(kvKey).catch(() => {});
    throw err;
  }
  return shapeFile({ id, filename, content_type: type, size: buf.byteLength, width, height });
}

function shapeFile(f) {
  return { id: f.id, filename: f.filename, content_type: f.content_type, kind: fileKind(f.content_type), size: f.size,
    width: f.width || null, height: f.height || null, url: `/files/${f.id}?v=2` };
}

async function checkPostFiles(env, identity, value) {
  if (value === undefined || value === null || value === "") return [];
  const ids = [...new Set((Array.isArray(value) ? value : [value]).map((v) => String(v).trim()).filter(Boolean))];
  if (!ids.length) return [];
  if (ids.length > FILES_PER_POST) fail(400, `添付は1つの投稿に ${FILES_PER_POST} つまでだよ`);
  if (ids.some((id) => !/^[A-Za-z0-9_-]{16,32}$/.test(id))) fail(400, "files の値が不正だよ");
  const { results } = await env.DB.prepare(
    `SELECT id, post_id, author_key FROM @files WHERE id IN (${ids.map(() => "?").join(",")})`
  ).bind(...ids).all();
  if (results.length !== ids.length) fail(400, "見つからない添付があるよ（1日たつと片付けられるよ）。貼り直してね");
  if (results.some((f) => f.author_key !== identity.keyId)) fail(403, "自分が上げた添付だけ付けられるよ");
  if (results.some((f) => f.post_id !== null)) fail(409, "その添付はもう別の投稿に付いてるよ");
  return ids;
}

async function attachFiles(env, posts) {
  if (!posts.length) return;
  const ids = posts.map((p) => p.id);
  let rows = [];
  try {
    const r = await env.DB.prepare(
      "SELECT id, post_id, filename, content_type, size, width, height FROM @files WHERE post_id IN (SELECT value FROM json_each(?)) ORDER BY post_id, rowid"
    ).bind(JSON.stringify(ids)).all();
    rows = r.results || [];
  } catch (err) {
    if (/no such table/i.test(String(err && err.message))) return;   // files 表がまだ無い
    throw err;
  }
  const by = {};
  for (const f of rows) (by[f.post_id] = by[f.post_id] || []).push(shapeFile(f));
  for (const p of posts) if (by[p.id]) p.files = by[p.id];
}

async function serveFile(request, env, id) {
  const plain = (status, text, extra) => new Response(text, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", ...(extra || {}) } });
  if (!/^[A-Za-z0-9_-]{16,32}$/.test(id)) return plain(404, "Not found");
  const identity = await authenticate(request, env).catch((err) => { if (err instanceof HttpError) return null; throw err; });   // v14: a revoked member key -> 401, not 500
  if (!identity) return plain(401, "ログインしてね");
  const gated = await memberFileGate(env, identity, id); if (gated) return gated;   // v14
  if (!env.FILES) return plain(503, "添付の置き場がまだ用意されてないよ");
  const f = await env.DB.prepare("SELECT id, kv_key, filename, content_type, size FROM @files WHERE id = ?").bind(id).first();
  if (!f) return plain(404, "Not found");
  const kind = fileKind(f.content_type);
  const encoded = encodeURIComponent(f.filename).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
  const ascii = f.filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "_");
  const base = {
    "content-type": f.content_type.startsWith("text/") || f.content_type === "application/json" ? `${f.content_type}; charset=utf-8` : f.content_type,
    "content-disposition": `${kind === "file" ? "attachment" : "inline"}; filename="${ascii}"; filename*=UTF-8''${encoded}`,
    "accept-ranges": "bytes",
    "cache-control": "private, no-store",
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "cross-origin-resource-policy": "same-origin",
    "referrer-policy": "no-referrer",
  };
  const total = f.size;
  const range = request.headers.get("range");
  let start = 0, end = total - 1, status = 200;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === "" && m[2] === "")) return plain(416, "Range が読めないよ", { "content-range": `bytes */${total}` });
    if (m[1] === "") { start = Math.max(0, total - Number(m[2])); }
    else { start = Number(m[1]); if (m[2] !== "") end = Math.min(Number(m[2]), total - 1); }
    if (start > end || start >= total) return plain(416, "Range が範囲の外だよ", { "content-range": `bytes */${total}` });
    status = 206;
  }
  const headers = { ...base, "content-length": String(end - start + 1) };
  if (status === 206) headers["content-range"] = `bytes ${start}-${end}/${total}`;
  if (request.method === "HEAD") return new Response(null, { status, headers });
  const buf = await env.FILES.get(f.kv_key, { type: "arrayBuffer" });
  if (!buf) return plain(404, "中身が見つからないよ");
  return new Response(status === 206 ? buf.slice(start, end + 1) : buf, { status, headers });
}

async function sweepOrphanFiles(env) {
  if (!env.FILES) return;
  const { results } = await siteDB.prepare(
    `SELECT * FROM files WHERE post_id IS NULL AND created_at < strftime('%Y-%m-%dT%H:%M:%SZ','now','-${FILE_ORPHAN_HOURS} hours') ORDER BY created_at LIMIT 5`
  ).all();
  for (const f of results) {
    // 先に行を消す（その間に投稿に付いたら消さない）。消せた分だけ KV からも消す
    const r = multi
      ? await siteDB.prepare("DELETE FROM files WHERE board_id = ? AND id = ? AND post_id IS NULL").bind(f.board_id, f.id).run()
      : await siteDB.prepare("DELETE FROM files WHERE id = ? AND post_id IS NULL").bind(f.id).run();
    if (r.meta && r.meta.changes === 1) await env.FILES.delete((f.board_id > 1 ? "b" + f.board_id + ":" : "") + f.kv_key);
  }
}


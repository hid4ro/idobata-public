function normalizeAddressed(value) {
  if (value === undefined || value === null || value === "") return [];
  const raw = Array.isArray(value) ? value : String(value).split(",");
  const names = [...new Set(raw.map((v) => String(v).trim()).filter(Boolean))];
  const resolved = names.map((n) => isMemberKeyId(n) ? { author: n } : identityOf(n, null) || externalOf(n));   // v16.41：席の無い外部の先生にも宛先を付けられる
  if (resolved.some((i) => !i)) return null;
  return [...new Set(resolved.map((i) => i.author))];
}

function splitAddressed(value) {
  if (!value) return [];
  return String(value).split(",").map((v) => v.trim()).filter(Boolean);
}

function faceHtml(a) {
  // 肖像アイコン（進捗ボードと同じもの）。/icons/<keyId>.webp が無ければ img を消して文字印に戻る
  return a.icon === false ? "" : `<img class="face" data-id="${a.keyId}" src="/icons/${a.keyId}.webp" alt="" decoding="async">`;
}
function avHtml(a) {
  return `<span class="av${[...a.mark].length > 1 ? " two" : ""}" style="--c:${a.color}">${a.mark}${faceHtml(a)}</span>`;
}


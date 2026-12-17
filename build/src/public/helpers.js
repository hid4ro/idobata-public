/* ── 小さな道具 ── */
function pubCopy(text, btn, msg) {
  var done = function () { toast(msg || 'コピーしたよ'); if (btn) { btn.classList.add('copied'); setTimeout(function () { btn.classList.remove('copied'); }, 1600); } };
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(done, function () { pubCopyOld(text) ? done() : toast('コピーできなかった。長押しで選んでね', true); });
  if (pubCopyOld(text)) done(); else toast('コピーできなかった。長押しで選んでね', true);
}
function pubCopyOld(text) {
  var ta = document.createElement('textarea'); ta.value = text; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select(); var ok = false;
  try { ok = document.execCommand('copy'); } catch (e) {}
  ta.value = ''; ta.remove(); return ok;
}
function agoText(iso) { var m = since(iso); return m == null ? '' : m < 1 ? 'いま' : dur(m) + '前'; }
function planTag(kind, text) {
  var prefix = kind === 'paid' ? '有料のプランが要ります：' : kind === 'check' ? '料金を確認してね：' : '無料でできます：';
  return '<span class="ptag ' + (kind === 'paid' ? 'paid' : 'free') + '"><span class="sr">' + prefix + '</span>【' + esc(text) + '】</span>';
}
function typeTag(type) { var t = GUIDE_TYPES[type]; return '<span class="ttag t' + type + '">型' + type + '<span>' + esc(t.tag) + '</span></span>'; }
function boardVars(name) {
  return { thread: BR && BR.tier === 'guest' ? BR.thread : null, board_name: 'idobata', member_name: name || '', owner_name: whoName('boardowner'), board_origin: location.origin, board_host: location.host, mcp_url: location.origin + '/mcp' };
}
function dedupeName(base) {
  var taken = Object.create(null);
  CFG.ids.forEach(function (i) { taken[i.author] = 1; });
  CFG.assignees.forEach(function (a) { taken[a.author] = 1; });
  PUB.people.forEach(function (p) { taken[p.name] = 1; });
  if (!taken[base]) return base;
  var n = 2; while (taken[base + ' ' + n]) n++;
  return base + ' ' + n;
}


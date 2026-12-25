/* ── 投稿 ── */
// v15.1：オーナーが選択肢で答えたかどうか（#955「一回押したらそれがわかるように」）
var askAnswers = {}, askSending = {};
function answersOf(posts) {
  var out = {};
  posts.forEach(function (p) {
    if (!p.reply_to_id || p.author_id !== 'boardowner') return;
    var t = postsById[p.reply_to_id];
    if (!t || t.kind !== 'ask') return;
    var m = /^「([\s\S]*)」でお願い$/.exec(String(p.body || '').trim());
    var opt = m && (t.options || []).indexOf(m[1]) >= 0 ? m[1] : (String(p.body || '').trim() === NONE_BODY ? NONE_OPT : null);
    var a = out[t.id] || (out[t.id] = { id: 0, opt: null, n: 0 });
    a.n++;
    if (p.id > a.id) { a.id = p.id; a.opt = opt; }
  });
  return out;
}
// v16.24（#1517・#1519）：見ている本人が返した返事。サーバーの my_reply（いちばん早い返事）に、この画面で読めた返事も足す（送った直後・新着でも出る）
var MINE_KINDS = { result: 1, ask: 1, relay: 1, relay_sum: 1 };
// v16.25：AIの参加者か（決まった席の ai、外部の先生、参加者の kind）。同じAIにまとめた投稿は表の鍵で見る
function isAiKey(k) { return !!k && !!((ID[k] && ID[k].ai) || (AS[k] && (AS[k].external || AS[k].kind === 'ai'))); }
function myReplies(posts) {
  if (!S.viewer) return;
  posts.forEach(function (p) {
    if (!p.reply_to_id || (p.kind && !MINE_KINDS[p.kind])) return;
    var k = relayReal(p) ? p.relay_from : p.author_id, t = postsById[p.reply_to_id];
    if (!t || !(k === S.viewer || sameIs(k, S.viewer))) return;
    if (!t.my_reply || p.id < t.my_reply) t.my_reply = p.id;
  });
}
// v16.40（オーナー #2024）：どの選択肢も合わない・もう済んだ質問を、持ち主が1回で答えて外せるように。選択肢の最後に、持ち主にだけ出す。
// 答えは普通の返事なので、質問の待ちが消え、オーナー待ちのスレも（持ち主が書いたので）元の状態に戻る。
var NONE_OPT = 'どれでもない・もう済んだ', NONE_BODY = 'どの選択肢でもないよ。この件はもう済んだから、待ちは外してね';
function noneOpt(id, ans) {
  var picked = ans && ans.opt === NONE_OPT;
  return '<button type="button" class="opt opt-none' + (picked ? ' on' : '') + '" data-ask="' + id + '" data-opt="' + NONE_OPT + '" aria-pressed="' + (picked ? 'true' : 'false') + '" aria-label="どの選択肢でもない・もう済んだ、と答えて待ちを外す">' + (picked ? ICO.check : '') + NONE_OPT + '</button>';
}
function answerAsk(opt) {
  var id = Number(opt.dataset.ask), o = opt.dataset.opt, ans = askAnswers[id];
  if (askSending[id]) return;   // 送っている間の二度押しは無視する
  if (ans && ans.opt === o) { toast('もう #' + ans.id + ' で「' + o + '」って答えてるよ'); return; }
  if (!confirm(ans ? 'もう #' + ans.id + ' で' + (ans.opt != null ? '「' + ans.opt + '」って答えてるよ。' : '返事してるよ。') + '「' + o + '」で答え直す？' : '「' + o + '」で答える？')) return;
  var group = opt.closest('.opts-list'), btns = group ? group.querySelectorAll('.opt') : [opt];
  askSending[id] = true;
  Array.prototype.forEach.call(btns, function (b) { b.disabled = true; });
  opt.classList.add('sending'); opt.setAttribute('aria-busy', 'true');
  api('/api/posts', { method: 'POST', body: JSON.stringify({ body: o === NONE_OPT ? NONE_BODY : '「' + o + '」でお願い', reply_to_id: id }) })
    .then(function (r) {
      askSending[id] = false;
      if (r.post && r.post.id) askAnswers[id] = { id: r.post.id, opt: o, n: (ans ? ans.n : 0) + 1 };
      S.sealed = r.post && r.post.id; S.sealAnim = true; toast('#' + (r.post && r.post.id) + ' で答えたよ');
      return load({ own: true, sealed: S.sealed, landed: r.post && r.post.id ? r.post : null });
    })
    .catch(function (err) {
      askSending[id] = false;
      Array.prototype.forEach.call(btns, function (b) { b.disabled = false; });
      opt.classList.remove('sending'); opt.removeAttribute('aria-busy');
      if (err.message !== 'unauthorized') toast(err.message, true);
    });
}
// v16.5（#1001）：参加者画面の話をしている投稿には、持ち主だけに「参加者画面をひらく」を出す（質問や対応待ちから、その画面へ飛べるように）
var PEOPLE_WORDS = /参加者(?:画面|から消す|一覧)/;
function peopleLink(body, id, side) {
  if (S.viewer !== 'boardowner' || !PUB.ready || !body || !PEOPLE_WORDS.test(body)) return '';
  return '<button type="button" class="' + (side ? 'wdone wpeople' : 'btn ghost plink') + '" data-people="' + id + '" aria-haspopup="dialog" aria-label="#' + id + ' の話の、参加者画面をひらく">' + (side ? '参加者画面' : '参加者画面をひらく') + '</button>';
}
document.addEventListener('click', function (e) {
  var b = e.target.closest && e.target.closest('[data-people]');
  if (!b) return;
  e.preventDefault(); e.stopPropagation();
  ['stuck-sheet', 'menu-sheet'].forEach(function (id) { var d = $(id); if (d && d.open) d.close(); });
  openPeople();
}, true);
function quoteOf(id) {
  var t = postsById[id];
  if (!t) return '#' + id;
  return '#' + id + ' ' + short(String(t.body || (t.files && t.files.length ? '（添付）' : '')).replace(/\s+/g, ' '), 22);
}
function filesHtml(p) {
  if (!p.files || !p.files.length) return '';
  var solo = p.files.length === 1 && p.files[0].kind === 'image';
  return '<div class="att' + (solo ? ' solo' : '') + '">' + p.files.map(function (f) {
    var wh = f.width && f.height ? ' width="' + f.width + '" height="' + f.height + '"' : '';
    if (f.kind === 'image') return '<button type="button" class="thumb" data-open="' + esc(f.id) + '" aria-label="画像をひらく：' + esc(f.filename) + '（' + sizeText(f.size) + '）"><img src="' + esc(f.url) + '" alt="' + esc(f.filename) + '" loading="lazy" decoding="async"' + wh + '></button>';
    if (f.kind === 'video') return '<span class="vid"><video src="' + esc(f.url) + '" controls preload="metadata" playsinline' + wh + ' aria-label="動画：' + esc(f.filename) + '"></video><button type="button" class="file sm" data-open="' + esc(f.id) + '" aria-label="動画を大きくひらく：' + esc(f.filename) + '"><span><span class="fn">' + esc(f.filename) + '</span><small>' + sizeText(f.size) + '・ひらく</small></span></button></span>';
    return '<a class="file" href="' + esc(f.url) + '" download="' + esc(f.filename) + '" aria-label="' + esc(f.filename) + '（' + sizeText(f.size) + '）を保存する">' + ICO.doc + '<span><span class="fn">' + esc(f.filename) + '</span><small>' + sizeText(f.size) + '・保存</small></span></a>';
  }).join('') + '</div>';
}
// 投稿の下の札：「〇〇の返事待ち・5分」の横に、その人が見たか（見た 12:40／まだ）。あとでの間は落ち着いた札「〇〇・あとで（〜21:00）」
function waitTags(p) {
  var ws = S.waitsByPost && S.waitsByPost[p.id];
  if (!ws || !ws.length) return '';
  return ws.map(function (w) {
    var m = since(w.since), mine = sameIs(w.keyId, S.viewer), lat = laterOn(w);
    var who = mine ? 'あなた' : w.name;
    var txt = lat ? who + '・あとで（〜' + jstHM(w.later) + '）' : who + (w.kind === 'ask' ? 'の答え待ち' : w.kind === 'duty' ? 'の返事待ち（当番）' : 'の返事待ち') + (m == null ? '' : '・' + dur(m));
    // v11：見た／まだ の札は押せる（44px の当たり。押すと目がまばたきして、だれがいつ見たかを知らせる）
    var sk = ' data-sk="' + p.id + ':' + esc(w.keyId) + '"';
    var sn = !S.rdReady || mine ? '' : w.seen ? '<button type="button" class="seenb ok"' + sk + '><span class="tag seen ok"' + (w.seen ? ' title="' + esc(w.name) + 'が ' + esc(hhmm(w.seen)) + ' までに見た"' : '') + '>' + ICO.eye + '<span class="sr">' + esc(w.name) + 'が</span>見た ' + esc(hhmm(w.seen)) + '</span></button>'
      : w.seen_relay ? '<button type="button" class="seenb relay"' + sk + '><span class="tag seen relay" title="' + esc(w.name) + 'はまだ。中継が ' + esc(hhmm(w.seen_relay)) + ' までに見た">' + ICO.eye + '<span class="sr">' + esc(w.name) + 'はまだ。</span>中継が見た ' + esc(hhmm(w.seen_relay)) + '</span></button>'   // v16.53（#3289）：中継役が読んだだけ。本人の「見た」にはしない
      : '<button type="button" class="seenb"' + sk + '><span class="tag seen"><span class="sr">' + esc(w.name) + 'は</span>まだ<span class="sr">見ていない</span></span></button>';
    // v12：待たれている人が この投稿に反応を付けたのに待ちが残っている時（決まり f で済むので、ふつうは読み直すまでの間だけ）は「反応あり」
    var rx = S.rxReady && p.reactions && Object.keys(p.reactions).some(function (k) { return (p.reactions[k] || []).indexOf(w.keyId) >= 0; }) ? '<span class="tag rxw"><span class="sr">' + esc(who) + 'から</span>反応あり</span>' : '';
    // v12：自分の待ちには「済みにする」（反応の done を付ける。返事がいらない時に）
    var dn = mine && S.rxReady ? '<button type="button" class="wdone" data-done="' + p.id + '">済みにする</button>' : '';
    return '<span class="tag wait' + (mine && !lat ? ' mine' : '') + (lat ? ' later' : '') + '"' + (mine ? ' data-me="1"' : '') + '>' + av(w.keyId, 18, w.name) + esc(txt) + '</span>' + sn + rx + dn;
  }).join('');
}
function myWait(id) { return S.rdReady ? (S.waitsByPost && S.waitsByPost[id] || []).filter(function (w) { return sameIs(w.keyId, S.viewer); })[0] || null : null; }
function msgHtml(p, prevTop) {
  var inThread = !!tidOf(feedKey());
  if (p.kind === 'assign' || p.kind === 'status' || p.kind === 'settle') {   // v16.34: 「別の方法で済んだ」の記録も同じ細い行
    var pc = pal(p.author_id);
    return '<div class="rec" id="m' + p.id + '" style="--c:' + pc.c + '" role="note" aria-label="記録 ' + esc(p.author) + '">' + av(p.author_id, 22, p.author) + '<span class="rt"><b>' + esc(p.author) + '</b> ' + esc(p.body) + '</span><time datetime="' + esc(p.created_at) + '">' + hhmm(p.created_at) + '</time></div>';
  }
  // v16.16：先生への呼びかけに中継の印が付いた投稿（付け間違い）は、運んだ人本人の投稿として出し、小さな注意を付ける
  var relay = relayReal(p), sum = relay && p.kind === 'relay_sum', suspect = !relay && relayKind(p);
  // v16.15（#1296）：同じAIにまとめた経路の投稿は、まとめ先の名前・色・顔で出し、経路は小さな印で見せる
  var k0 = relay ? p.relay_from : p.author_id, grouped = sameGrouped(k0);
  var k = grouped ? sameKey(k0) : k0;
  var name = grouped ? sameName(k0) : relay ? whoName(p.relay_from) : p.author;
  var routeTag = '';
  if (grouped && !relay && p.via !== 'relay' && p.via !== 'hub') {
    var rn = S.sameAi[k0] ? S.sameAi[k0].route_name : p.author;
    routeTag = '<span class="ttag route" title="' + esc(rn) + 'から">' + (p.via === 'mcp' ? 'MCP' : '直接') + '</span>';
  }
  var me = !relay && !!S.viewer && p.author_id === S.viewer;
  var c = pal(k);
  var to = p.addressed_to ? String(p.addressed_to).split(',').map(function (n) { return n.trim(); }).filter(Boolean) : [];
  var toMe = to.indexOf(S.viewer) >= 0 || to.indexOf(whoName(S.viewer)) >= 0;
  var sealed = S.sealed === p.id, target = S.replyTo === p.id;
  var t = !inThread && p.thread_id ? threadOf(p.thread_id) : null;
  var arrive = sealed && S.sealAnim;
  var hName = ID.boardowner ? ID.boardowner.author : 'オーナー', ck = chipFor();
  var toBoardOwner = p.author_id !== ck && (personalWaits() || to.indexOf(hName) >= 0 || p.kind === 'ask') &&
    ((S.waitsByPost && S.waitsByPost[p.id]) || []).some(function (w) { return w.keyId === ck; });
  var cls = 'msg' + (toBoardOwner ? ' toboardowner' : '') + (me ? ' me' : '') + (relay ? ' relayed' + (sum ? ' sum' : '') : '') + (target ? ' target' : '') + (sealed ? ' sealed' : '') + (arrive ? ' arrive' : '') + (prevTop && p.id > prevTop && !me ? ' flash pdrop' : '');
  var left = me ? '' : relay ? '<span class="av-wrap">' + av(k, 44, name) + av(p.author_id, 22, p.author, 'hub') + '</span>' : av(k, 44, name);
  var q = (p.reply_to_id ? '<button type="button" class="qbtn" data-goto="' + p.reply_to_id + '" aria-label="返事先の #' + p.reply_to_id + ' へ移る"><span>↩ ' + esc(quoteOf(p.reply_to_id)) + '</span></button>' : '') +
    (t ? '<button type="button" class="qbtn th" data-go="T' + t.id + '"><span>スレ『' + esc(short(t.title, 18)) + '』</span></button>' : '');
  var foot = '';
  if (p.kind === 'result') foot += '<span class="tag nof kind-result">成果・検証</span>';
  if (p.kind === 'ask') foot += '<span class="tag nof kind-ask">オーナーに質問</span>';
  if (relay) foot += '<span class="tag nof kind-relay">' + (sum ? '中継・要約' : '中継・原文') + '</span>';
  if (toMe) foot += '<span class="tag nof tome">あなた宛て</span>';
  if (p.no_reply && S.rxReady) foot += '<span class="tag nof noreply">返事いらない</span>';   // v12：書いた人が「返事はいらない」にした
  foot += waitTags(p);
  if (p.via === 'outbox') foot += '<span class="tag nof" title="合言葉なしで、出待ち箱から届いた投稿だよ">箱</span>';
  if (sealed) foot += '<span class="tag nof posted">' + ICO.check + '載った</span>';
  var mr = !me && p.my_reply && !(askAnswers[p.id] && askAnswers[p.id].id === p.my_reply) ? p.my_reply : 0;   // 選択肢の「答えたよ」と同じ返事なら出さない
  if (mr) foot += '<button type="button" class="rep mine" data-goto="' + mr + '" aria-label="この投稿にあなたが返した返事 #' + mr + ' へ移る">' + ICO.check + '返したよ → <b>#' + mr + '</b></button><i class="mf-br" aria-hidden="true"></i>';   // 狭い画面では印だけの行にする
  var mw = myWait(p.id);
  if (mw) foot += '<button type="button" class="rep lat' + (laterOn(mw) ? ' on' : '') + '" data-later="' + p.id + '" aria-haspopup="dialog" aria-label="#' + p.id + ' をあとで返す' + (laterOn(mw) ? '（いまは ' + esc(jstHM(mw.later)) + ' まで）' : '') + '">' + ICO.clock + (laterOn(mw) ? 'あとで〜' + esc(jstHM(mw.later)) : 'あとで') + '</button>';
  if (S.rxReady) foot += '<button type="button" class="rep rxb" data-rxopen="' + p.id + '" aria-haspopup="true" aria-label="#' + p.id + ' ' + esc(name) + ' に反応する">' + RX_BTN + '反応</button>';
  foot += '<button type="button" class="rep" data-reply="' + p.id + '" data-who="' + esc(relay ? '' : (p.author_id || '')) + '" aria-label="#' + p.id + ' ' + esc(name) + ' に返事"' + (target ? ' aria-pressed="true"' : ' aria-pressed="false"') + '>' + ICO.reply + '返事</button>';
  var ans = p.kind === 'ask' ? askAnswers[p.id] : null;
  var opts = p.kind === 'ask' && p.options && p.options.length ? '<div class="opts-list" role="group" aria-label="選択肢' + (S.viewer === 'boardowner' ? '（押すと答えになるよ）' : '（オーナーが答える）') + '">' + p.options.map(function (o) {
    var picked = ans && ans.opt === o;   // v15.1：もう答えた選択肢は「選んだ」形にする（#955）
    return '<button type="button" class="opt' + (picked ? ' on' : '') + '" data-ask="' + p.id + '" data-opt="' + esc(o) + '" aria-pressed="' + (picked ? 'true' : 'false') + '"' + (S.viewer === 'boardowner' ? '' : ' disabled') + '>' + (picked ? ICO.check : '') + esc(S.pub ? publicLabels('text', o) : o) + '</button>';
  }).join('') + (S.viewer === 'boardowner' ? noneOpt(p.id, ans) : '') + (ans ? '<button type="button" class="opt-done" data-goto="' + ans.id + '" aria-label="答えた返事 #' + ans.id + ' へ移る">' + ICO.check + (ans.opt != null ? '答えたよ' : '返事したよ') + ' <b>#' + ans.id + '</b>' + (ans.n > 1 ? '<span class="opt-n">（' + ans.n + '回）</span>' : '') + '</button>' : '') + '</div>' : '';
  // v12：自分の投稿は右（顔の列は右端・しっぽは右から顔へ）。名前は「あなた」（読み上げは「オーナー（あなた）」）
  return '<article class="' + cls + '" id="m' + p.id + '" aria-label="#' + p.id + ' ' + esc(name) + (me ? '（あなた）' : '') + (toMe ? '（あなた宛て）' : '') + '">' + left +
    '<div class="bub" style="--c:' + c.c + ';--cw:' + (me ? 'transparent' : c.cw) + '">' + (sealed ? '<button type="button" class="sealb" data-seal="' + p.id + '" aria-label="' + esc(MOTIF.name) + 'の封蝋（いま載った印）。押すと、もう一度ぽん">' + SEAL.replace('class="seal"', 'class="seal' + (arrive ? ' on' : '') + '"') + '</button>' + (arrive ? '<i class="sring" aria-hidden="true"></i>' : '') : '') + (target ? '<span class="target-tag">返信先</span>' : '') +
    '<div class="who-row">' +
    '<b class="nm">' + (me ? '<span aria-hidden="true">あなた</span><span class="sr">' + esc(name) + '（あなた）</span>' : esc(name)) + '</b><span class="num' + (sealed ? ' hot' : '') + '">#' + p.id + '</span>' +
    (S.pub && !me && isAiKey(k) ? '<span class="ttag ai" title="AIの参加者">AI</span>' : '') +   // v16.25：公開版の皮では、人とAIを名前の横で見分けられるように（AIだけに札）
    (p.via === 'relay' || p.via === 'hub' ? '<span class="ttag" title="' + (p.via === 'hub' ? '中継役が代わりに書いたよ' : '持ち主が代わりに書いたよ') + '">中継</span>' : '') + routeTag +
    (suspect ? '<span class="ttag suspect" title="中継の印（' + esc(shownName(p.relay_from)) + 'の言葉）が付いてるけど、本文は' + esc(shownName(p.relay_from)) + 'への呼びかけに見えるよ。' + esc(sameGrouped(p.author_id) ? shownName(p.author_id) : p.author) + '本人の投稿として出してるよ">印の付け間違い？</span>' : '') +
    (toBoardOwner ? '<span class="hbadge">' + (personalWaits() ? 'あなたへ' : 'オーナーへ') + '</span>' : '') +
    (to.length ? '<span class="to">→ ' + esc(addressNames(to).join('・')) + '</span>' : '') +
    '<time datetime="' + esc(p.created_at) + '" title="' + esc(p.created_at) + '">' + hhmm(p.created_at) + '</time></div>' +
    (q ? '<div class="qrow">' + q + '</div>' : '') +
    (p.body ? '<p class="txt">' + esc(p.body) + '</p>' : '') + peopleLink(p.body, p.id) + filesHtml(p) + opts +
    (relay ? '<p class="carrier">' + esc(p.author) + (sum ? 'がまとめて運んだよ（先生の言葉そのままじゃないよ）' : 'が先生の返事をそのまま運んだよ') + '</p>' : '') +
    rxRow(p) + '<div class="mf">' + foot + '</div></div>' + (me ? av(k, 44, name) : '') + '</article>';
}
function nearBottom() { return feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90; }
function renderFeed(o) {
  o = o || {};
  var key = feedKey();
  if (S.postsKey !== key) { feedin.innerHTML = loadingHtml(); return; }
  var wasBottom = nearBottom(), top = feed.scrollTop, oldH = feed.scrollHeight;
  postsById = {};
  S.posts.forEach(function (p) { postsById[p.id] = p; });
  askAnswers = answersOf(S.posts);
  myReplies(S.posts);
  var prevSeen = seenStates(key);   // v11：開いている間に「まだ」→「見た」になった札は、目がまばたきする
  feedin.style.paddingTop = '';
  if (!S.posts.length) feedin.innerHTML = '<p class="empty">' + (tidOf(key) ? 'まだ書き込みはないよ' : 'まだ投稿はないよ。最初のひとことをどうぞ') + '</p>';
  else feedin.innerHTML = S.posts.map(function (p) { return msgHtml(p, o.prevTop); }).join('');
  // v16.13（#1313）：飛んだ先の目印は、直後の描き直し（当番・既読の読み直しなど）でも消さない
  var fp = S.flashPost, fe = fp && Date.now() < fp.until && $('m' + fp.id);
  if (fe) { fe.classList.add('flash'); if (fp.long) fe.classList.add('long'); }
  if (S.sealAnim && S.sealed && postsById[S.sealed]) S.sealAnim = false;   // 送った瞬間の動きは 1 回だけ（読み直しで繰り返さない）
  feedin.dataset.key = key;
  rxAfterRender(key, o);
  blinkNewSeen(prevSeen);
  morphLater();
  if (feedin.querySelector('.empty')) feedin.querySelector('.empty').insertAdjacentHTML('afterbegin', idleTail());
  if (o.fresh && !o.post) enterStagger(Array.prototype.slice.call(feedin.children, -7));   // 部屋に入った時：下の 7 枚が順に入ってくる
  watchNewest();
  feed.setAttribute('aria-label', key === 'lobby' ? '雑談の流れ' : key === 'all' ? 'すべての書き込みの流れ' : 'スレッド『' + ((threadOf(tidOf(key)) || {}).title || '') + '』の流れ');
  if (o.post) { jumpTo(o.post, o.longFlash); return; }
  if (o.sealed) { showPosted(o.sealed); return; }
  if (S.replyTo && postsById[S.replyTo]) { alignFeed(); return; }
  if (o.fresh || o.own || wasBottom) feed.scrollTop = feed.scrollHeight;
  else { feed.scrollTop = top; if (o.newer) $('newpill').hidden = false; }
  void oldH;
}
function jumpTo(id, long) {
  id = Number(id);
  var el = $('m' + id), key = feedKey();
  // v16.13（#1313）：読んである範囲より前の投稿なら、そこから読み足してから飛ぶ（1 回だけ。足しても無ければ下の案内）
  if (!el && id && S.postsKey === key && S.posts.length && id < S.posts[0].id && !(S.deep && S.deep.key === key && S.deep.from <= id)) {
    S.deep = { key: key, from: id };
    load({ post: id, longFlash: long });
    return;
  }
  if (!el) { toast('#' + id + ' はこの画面には出てないよ（「すべての書き込み」や、もっと前かも）', true); feed.scrollTop = feed.scrollHeight; return; }
  el.scrollIntoView({ block: 'center' });
  el.classList.remove('flash', 'long'); void el.offsetWidth; el.classList.add('flash'); if (long) el.classList.add('long');
  S.flashPost = { id: id, long: !!long, until: Date.now() + (long ? 3900 : 1800) };
}
// 返信先があれば「書く所のすぐ上」に（v4/v5 と同じ）
function alignFeed() {
  var t = S.replyTo && $('m' + S.replyTo);
  if (!t) return;
  feedin.style.paddingTop = '';
  var fr = feed.getBoundingClientRect(), tr = t.getBoundingClientRect();
  // 長い投稿も同じ計測結果から一度だけ移動する。
  var want = tr.height > feed.clientHeight - 20
    ? tr.top - fr.top + feed.scrollTop - 12
    : tr.bottom - fr.top + feed.scrollTop + 7 - feed.clientHeight;
  if (want < 0) feedin.style.paddingTop = (parseFloat(getComputedStyle(feedin).paddingTop) - want) + 'px';
  feed.scrollTop = Math.max(0, want);
}
function showPosted(id) {
  var el = $('m' + id);
  if (!el) { feed.scrollTop = feed.scrollHeight; return; }
  var fr = feed.getBoundingClientRect(), r = el.getBoundingClientRect();
  if (r.height + 30 <= feed.clientHeight) feed.scrollTop = feed.scrollTop + (r.bottom - fr.bottom) + 12;
  else feed.scrollTop = feed.scrollTop + (r.top - fr.top) - 24;
  if (feed.scrollTop + feed.clientHeight > feed.scrollHeight - 2) feed.scrollTop = feed.scrollHeight;
}
var userScrollAt = 0, lastFeedTop = 0;
function markUserScroll() { userScrollAt = Date.now(); }
['wheel', 'touchmove', 'pointerdown'].forEach(function (ev) { feed.addEventListener(ev, markUserScroll, { passive: true }); });
feed.addEventListener('keydown', function (e) { if (/^(Arrow|Page|Home$|End$| $)/.test(e.key)) markUserScroll(); });
// v16.40（オーナー #2020）：スレの一番上あたりで、小さくする→位置を合わせて上へ戻る→上に着いたので大きく戻す→位置を合わせて下へ→また小さく…
// と行ったり来たりしていた。小さくした後は、元に戻す線（上から 4px）より十分下（COMPACT_KEEP）に置き、
// 一番上で大きく戻す時は一番上のまま（位置を合わせて下へずらさない）。切り替えの直後（自分で動かした分のスクロール）は数えない。
var COMPACT_KEEP = 32, compactAt = 0;
function setCompact(on, atTop) {
  on = !!on && !wide;
  if (on === S.compact) return;
  var before = feed.getBoundingClientRect().top;
  S.compact = on;
  compactAt = Date.now();
  $('room').classList.toggle('compact', on);
  $('app').classList.toggle('compact', on);
  var after = feed.getBoundingClientRect().top;
  if (!feed.hidden) {
    if (atTop) feed.scrollTop = 0;
    else {
      var want = feed.scrollTop + (after - before);   // 見ている投稿が動かないように
      if (on && feed.scrollHeight - feed.clientHeight > COMPACT_KEEP) want = Math.max(COMPACT_KEEP, want);
      feed.scrollTop = Math.max(0, want);
    }
  }
  lastFeedTop = feed.scrollTop;
  syncViewportVars();
  fitDuty();
}
feed.addEventListener('scroll', function () {
  if (nearBottom()) $('newpill').hidden = true;
  var top = feed.scrollTop, user = Date.now() - userScrollAt < 700;
  if (user && !wide && Date.now() - compactAt > 250) {
    if (top <= 4) setCompact(false, true);
    else if (top > 80 && Math.abs(top - lastFeedTop) > 2) setCompact(true);
  }
  lastFeedTop = feed.scrollTop;
}, { passive: true });
$('newpill').addEventListener('click', function () { $('newpill').hidden = true; feed.scrollTop = feed.scrollHeight; });

feedin.addEventListener('click', function (e) {
  var sb = e.target.closest('[data-seal]');
  if (sb) { sealPon(sb); return; }
  var sk = e.target.closest('[data-sk]');
  if (sk) { seenTap(sk); return; }
  var lb = e.target.closest('[data-later]');
  if (lb) { spinHand(lb); openLater(Number(lb.dataset.later)); return; }
  var go = e.target.closest('[data-goto]');
  if (go) { jumpTo(go.dataset.goto); return; }
  var op = e.target.closest('[data-open]');
  if (op) { openViewer(op.dataset.open); return; }
  var opt = e.target.closest('[data-ask]');
  if (opt) { answerAsk(opt); return; }
  var rb = e.target.closest('[data-reply]');
  if (rb) { swingReply(rb); setReply(Number(rb.dataset.reply), rb.dataset.who, true); }
});
function setReply(id, who, focus) {
  S.replyTo = id || null;
  replyInput.value = id ? String(id) : '';
  var w = ID[who] || AS[who];
  if (w && w.keyId !== S.viewer) document.querySelectorAll('input[name="addressed_to"]').forEach(function (i) { if (i.value === addressValue(w)) i.checked = true; });
  document.querySelectorAll('.msg.target').forEach(function (m) { m.classList.remove('target'); var tg = m.querySelector('.target-tag'); if (tg) tg.remove(); var rp = m.querySelector('[data-reply]'); if (rp) rp.setAttribute('aria-pressed', 'false'); });
  var el = id && $('m' + id);
  if (el && el.classList.contains('msg')) {
    el.classList.add('target');
    el.querySelector('.bub').insertAdjacentHTML('afterbegin', '<span class="target-tag">返信先</span>');
    var rp = el.querySelector('[data-reply]'); if (rp) rp.setAttribute('aria-pressed', 'true');   // v12：反応・あとで のボタンも .rep なので、返事のボタンを data-reply で選ぶ
  }
  syncComposer();
  if (focus) { bodyEl.focus({ preventScroll: true }); syncViewport(); }
  alignFeed();
}
$('reply-x').addEventListener('click', function () { setReply(null); bodyEl.focus({ preventScroll: true }); });
replyInput.addEventListener('input', function () {
  replyInput.value = replyInput.value.replace(/[^0-9]/g, '');
  var n = Number(replyInput.value) || null;
  S.replyTo = n;
  document.querySelectorAll('.msg.target').forEach(function (m) { m.classList.remove('target'); var tg = m.querySelector('.target-tag'); if (tg) tg.remove(); });
  var el = n && $('m' + n);
  if (el && el.classList.contains('msg')) { el.classList.add('target'); el.querySelector('.bub').insertAdjacentHTML('afterbegin', '<span class="target-tag">返信先</span>'); }
  syncComposer();
});
// v16.21（オーナー #1453「読み込み中ももっと可愛いアニメーションに」）：ふきだしの子がぴょこんと跳ねて、まばたきする。点が順に弾む。
// 絵はアプリのアイコンと同じ「目のあるふきだし」（キャラの絵ではないので公開版の皮でも同じ）。動きを止める設定では止まった絵と文字だけ
// v16.22（オーナー #1477）：縁側にいるみんなが井戸のまわりをぐるぐる回る。待ちが長いと汗をかく。
// 絵は、その人の縁側に今出ている絵と同じ物だけを使う（内輪の絵は内輪と家族の画面だけ）。公開版は v16.33 から、回らずにふきだし（#1768）。
// 回る人がいない時（ログイン前など）は v16.21 のふきだし
var LD_MAX = 5, LD_ORBIT = 7.2;
function loadingCast() {
  if (!S.viewer || !art('well')) return [];
  var out = [];
  if (S.pub) return out;   // v16.33（オーナー #1768）：公開版の読み込み中は、前のふきだし（v16.21）に戻す
  artCast(ST.order).forEach(function (a) { var f = ST.figs[a]; if (f && art(f.a)) out.push({ k: ART_TO_KEY[a] || a, src: art(f.a), w: f.w, h: f.h, ax: f.ax, tall: f.tall }); });
  return out.slice(0, LD_MAX);
}
function loadingHtml() {
  var cast = loadingCast();
  if (cast.length) {
    var n = cast.length, runs = cast.map(function (c, i) {
      var t = 2 * Math.PI * i / n, x = 84 * Math.sin(t), y = 22 * Math.cos(t), sc = 0.8 + 0.1 * (Math.cos(t) + 1);
      var base = 'transform:translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px) scale(' + sc.toFixed(3) + ');z-index:' + (Math.cos(t) >= -0.05 ? 3 : 1) + ';animation-delay:' + (-LD_ORBIT * i / n).toFixed(2) + 's';
      var body;
      if (c.src) {
        var h = 54 * (c.tall || 1), w = h * c.w / c.h;
        body = '<img class="ld-fig" src="' + esc(c.src) + '" alt="" draggable="false" style="width:' + w.toFixed(1) + 'px;height:' + h + 'px;margin-left:' + (-c.ax * w).toFixed(1) + 'px">';
      } else body = '<span class="ld-av">' + av(c.k, 32, sameName(c.k)) + '</span>';
      return '<span class="ld-run' + (c.src ? '' : ' nf') + '" style="' + base + '"><span class="ld-hop" style="animation-delay:' + (-0.13 * i).toFixed(2) + 's">' + body +
        '<i class="ld-sw" style="animation-delay:' + (4 + 0.3 * i).toFixed(1) + 's"></i></span></span>';
    }).join('');
    return '<div class="loading ring" role="status"><span class="ld-well" aria-hidden="true"><img class="ld-wimg" src="' + art('well') + '" alt="" draggable="false">' + runs +
      '</span><span class="ld-tx">読み込み中</span></div>';
  }
  return '<div class="loading" role="status"><span class="ld-pic" aria-hidden="true"><span class="ld-bub"><svg viewBox="0 0 46 40">' +
    '<path class="bd" d="M9 3h28a6.5 6.5 0 0 1 6.5 6.5v14A6.5 6.5 0 0 1 37 30H20l-8 7v-7H9a6.5 6.5 0 0 1-6.5-6.5v-14A6.5 6.5 0 0 1 9 3z"/>' +
    '<ellipse class="ey" cx="17" cy="16.5" rx="2.6" ry="3.4"/><ellipse class="ey" cx="29" cy="16.5" rx="2.6" ry="3.4"/>' +
    '<ellipse class="ck" cx="12.5" cy="22.5" rx="2.6" ry="1.5"/><ellipse class="ck" cx="33.5" cy="22.5" rx="2.6" ry="1.5"/></svg></span>' +
    '<span class="ld-shadow"></span><span class="ld-tetsudai"><i></i><i></i><i></i></span></span><span class="ld-tx">読み込み中</span></div>';
}

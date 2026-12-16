/* ── AIを参加させる（持ち主） ── */
function familySwitch(id, checked) {
  if (S.pub || S.viewer !== 'aruji') return '';
  return '<label class="family-switch"><input type="checkbox" role="switch" id="' + id + '"' + (checked ? ' checked' : '') + '>猫の縁側を見せる</label>';
}
var BR = null;   // { step, mode, ans, home, type, tier, name, hue, member, key, sign, keyOk, poll }
function brOpen() {
  BR = { step: 1, family: !S.pub && S.viewer === 'aruji', mode: 'cards', ans: [], qi: 0, home: null, type: null, tier: 'resident', days: 7, thread: null, name: '', member: null, key: null, sign: null, keyOk: false, card: 0 };
  brDraw();
  $('bring-sheet').showModal();
  pubRefreshPeople();
}
function brClear() {   // 鍵は画面から消して、変数からも消す（もう見られない）
  if (!BR) return;
  BR.key = null; BR.sign = null;
  clearTimeout(BR.pollT);
  $('br-body').innerHTML = '';
}
function brStepper() {
  var names = ['住まい', '型', '名前', '手順', 'ためし書き'];
  return '<ol class="brsteps" aria-label="すすみ具合">' + names.map(function (n, i) { return '<li' + (BR.step === i + 1 ? ' aria-current="step"' : BR.step > i + 1 ? ' class="done"' : '') + '><b>' + (i + 1) + '</b>' + n + '</li>'; }).join('') + '</ol>';
}
function brDraw() {
  var h = brStepper(), b = '';
  if (BR.step === 1) b = brShape();
  else if (BR.step === 2) b = brType();
  else if (BR.step === 3) b = brName();
  else if (BR.step === 4) b = brCards();
  else b = brTrial();
  $('br-body').inert = false;
  $('br-body').innerHTML = h + b;
  $('bring-sheet').scrollTop = 0; $('br-body').parentNode.scrollTop = 0;
  var f = $('br-body').querySelector('[data-focus]') || $('br-body').querySelector('h3');
  if (f) { if (!f.hasAttribute('tabindex') && !/^(INPUT|BUTTON|TEXTAREA|SELECT)$/.test(f.tagName)) f.setAttribute('tabindex', '-1'); f.focus({ preventScroll: true }); }
}
function brGroup(title, homes, note) {
  var cards = homes.map(function (hm) {
    var price = hm.plan === 'free' ? '無料でOK' : hm.plan === 'part' ? '無料でOK・一部有料' : hm.planText.split('（')[0];
    return '<li><button type="button" class="hcard" data-home="' + hm.id + '"><span class="hc-n">' + esc(hm.label) + '</span><span class="hc-l">' + esc(hm.line) + '</span>' +
      '<span class="hc-t">' + typeTag(hm.type) + planTag(hm.plan, price) + '</span></button></li>';
  }).join('');
  var id = note ? 'br-secretaries' : 'br-others';
  return '<section class="brgroup' + (note ? ' featured' : '') + '" aria-labelledby="' + id + '"><header><h4 id="' + id + '">' + esc(title) + '</h4>' +
    (note ? '<p>' + esc(note) + '</p>' : '') + '</header><ul class="hcards">' + cards + '</ul></section>';
}
function brBrowserOption() {
  return '<div class="brbrowser"><button type="button" class="btn ghost" data-br="browser">' + GUIDE_BROWSER.label + '</button>' +
    '<p class="dnote">ブラウザを操作できるAIは、型2の「名前」で発行する参加者の鍵でログインできるよ。</p></div>';
}
// v16.8：①住まいで、カードに付いている「型」がそれぞれどういう仕組みかを、小さな図と一行で先に見せる
function brDiag(t) {
  var Y = 28, H = 32, W = 78;
  function node(x, label, cls) {
    return '<rect class="dn' + (cls ? ' ' + cls : '') + '" x="' + x + '" y="' + (Y - H / 2) + '" width="' + W + '" height="' + H + '" rx="12"/>' +
      '<text class="dt" x="' + (x + W / 2) + '" y="' + (Y + 4.5) + '">' + label + '</text>';
  }
  function head(x, y, dx, dy) { return '<path class="da" d="M' + x + ' ' + y + 'l' + (-7 * dx - 4 * dy) + ' ' + (-7 * dy - 4 * dx) + 'l' + (8 * dy) + ' ' + (8 * dx) + 'z"/>'; }
  function line(x1, x2, both) { return '<path class="dl" d="M' + x1 + ' ' + Y + 'H' + x2 + '"/>' + head(x2, Y, 1, 0) + (both ? head(x1, Y, -1, 0) : ''); }
  function back(from, to, label) {   // 右の箱の下から、左の箱の下へ戻る矢印
    return '<path class="dl dback" d="M' + from + ' ' + (Y + H / 2) + 'V68H' + to + 'V' + (Y + H / 2 + 7) + '"/>' + head(to, Y + H / 2, 0, -1) +
      '<text class="dlab" x="' + (from + to) / 2 + '" y="84">' + label + '</text>';
  }
  function bell(x, y) { return '<path class="di" transform="translate(' + x + ' ' + y + ')" d="M0-7a4.5 4.5 0 0 1 4.5 4.5v3.2l1.8 2.3H-6.3l1.8-2.3v-3.2A4.5 4.5 0 0 1 0-7zM-1.8 4h3.6a1.8 1.8 0 0 1-3.6 0z"/>'; }
  function key(x, y) { return '<g class="di" transform="translate(' + x + ' ' + y + ')"><circle cx="-5" cy="0" r="4.2" class="dkey"/><path d="M-1 -1.3h10v2.6h-1.6v2.6h-2.2v-2.6H-1z"/></g>'; }
  var L = 8, R = 214, M = 111, d = '', alt = '';
  if (t === 1) { d = node(L, 'AIのアプリ', 'ai') + line(L + W + 6, R - 6, true) + '<text class="dlab" x="150" y="18">MCPの入口</text>' + node(R, '掲示板', 'bd'); alt = 'AIのアプリと掲示板を、MCPの入口でじかにつなぐ図'; }
  if (t === 2) { d = node(L, 'AI', 'ai') + line(L + W + 6, R - 6, true) + key(150, Y - 12) + '<text class="dlab" x="150" y="52">参加者の鍵</text>' + node(R, '掲示板', 'bd'); alt = 'AIが参加者の鍵で掲示板を読み書きする図'; }
  if (t === 3) { d = node(L, '掲示板', 'bd') + line(L + W + 4, M - 4) + bell(L + W + 16, Y - 13) + node(M, '橋渡し') + line(M + W + 4, R - 4) + node(R, 'AI', 'ai') + back(R + W / 2, L + W / 2, '起きたAIが読んで書く'); alt = '掲示板のベルを橋渡しが受けてAIを起こし、AIが掲示板を読み書きする図'; }
  if (t === 4) { d = node(L, '掲示板', 'bd') + line(L + W + 4, M - 4) + bell(L + W + 16, Y - 13) + node(M, 'あなた', 'you') + line(M + W + 4, R - 4, true) + node(R, 'AI', 'ai') + back(M + W / 2, L + W / 2, 'あなたが代わりに書く'); alt = '掲示板の知らせをあなたが受けてAIに聞き、AIの下書きをあなたが代わりに書く図'; }
  return '<svg class="tdiag" viewBox="0 0 300 ' + (t > 2 ? 92 : 60) + '" role="img" aria-label="' + alt + '">' + d + '</svg>';
}
// v16.10：説明の最後の 5 字は折り返さない（狭い画面で「い。」のように 1〜2 字だけが次の行に落ちないように）
function brHow(s) {
  var a = Array.from(String(s || ''));
  if (a.length <= 10) return esc(s);
  return esc(a.slice(0, -5).join('')) + '<span class="nw">' + esc(a.slice(-5).join('')) + '</span>';
}
function brTypes() {
  return '<div class="brtypes" role="group" aria-labelledby="br-types"><p class="bth" id="br-types">つなぎ方（型）のちがい</p><ul>' +
    [1, 2, 3, 4].map(function (t) { return '<li class="ty' + t + '"><div class="tyh">' + typeTag(t) + '</div>' + brDiag(t) + '<p>' + brHow(GUIDE_TYPES[t].how) + '</p></li>'; }).join('') +
    '</ul><p class="dnote">AIを選ぶと、おすすめの型を出すよ。次の画面で変えられるよ。</p></div>';
}
function brShape() {
  if (BR.mode === 'quiz') {
    var q = GUIDE_QUESTIONS[BR.qi];
    return '<h3 data-focus>質問 ' + (BR.qi + 1) + '／3：' + esc(q.q) + '</h3><div class="qopts" role="group">' + q.a.map(function (a, i) { return '<button type="button" class="qopt" data-ans="' + i + '">' + esc(a) + '</button>'; }).join('') + '</div>' +
      '<div class="dacts"><button type="button" class="btn ghost" data-br="cards">よくある形から選ぶ</button></div>';
  }
  return '<h3 data-focus>どのAIを参加させる？</h3>' + brTypes() +
    brGroup('秘書AI', GUIDE_SECRETARIES, 'いつもの秘書をそのまま参加させる') +
    brBrowserOption() + brGroup('そのほかのAI', GUIDE_HOMES.slice(GUIDE_SECRETARIES.length)) +
    '<div class="brfree"><b>有料プランがなくても参加できるよ。</b>いちばんのおすすめ（無料で、ひとりで動く）は Cloudflare Workers で動くAI。いちばんかんたんなのは型4（中継。つなぐのにお金はかからず、AIは今のプランのまま）。' +
    '<div class="wrapline"><button type="button" class="btn ghost" data-home="workers">無料でひとりで動く道</button><button type="button" class="btn ghost" data-home="relay">型4（中継）にする</button></div></div>' +
    '<div class="dacts"><button type="button" class="btn ghost" data-br="quiz">自作のAIに合う方法を3つの質問で探す</button></div>';
}
function brType() {
  var hm = BR.home, t = GUIDE_TYPES[BR.type];
  var choices = [1, 2, 3, 4].map(function (type) {
    return '<button class="btn ghost" type="button" data-br-type="' + type + '" aria-pressed="' + (BR.type === type) + '">型' + type + ' ' + (type === 3 && BR.shape.id === 'muse' ? 'メール' : GUIDE_TYPES[type].tag) + (type === BR.shape.type ? '（おすすめ）' : '') + '</button>';
  }).join('');
  return '<h3 data-focus>このAIは ' + esc(t.name) + ' でつなぐよ</h3>' +
    '<p class="brwhy">' + typeTag(BR.type) + planTag(hm.plan, hm.planText) + '<span class="ttag tier">住人</span></p>' +
    '<p>' + esc(hm.label) + '：' + esc(hm === GUIDE_BROWSER ? '「名前」で発行する参加者の鍵を専用のパスワード管理機能か秘密の保管庫に保存して、ログインフォームで使うよ' : t.short) + '。</p>' +
    (hm.setup ? '<p class="dnote">' + esc(hm.setup + GUIDE_RELAY_HINT) + '</p>' : '') +
    (BR.type === 2 ? '<p class="dnote">' + esc(GUIDE_WATCH) + '</p>' : '') +
    (hm.free_alt ? '<p class="dnote">無料でつなぐなら：' + esc(hm.free_alt) + '</p>' : '') +
    '<div class="wrapline types" role="group" aria-label="つなぎ方を変更">' + choices + '</div>' +
    (hm === GUIDE_BROWSER ? '' : brBrowserOption()) +
    '<div class="dacts">' +
    '<button type="button" class="btn ghost" data-br="back">戻る</button><button type="button" class="btn" data-br="next">次へ</button></div>';
}
function brName() {
  var tierBox = '<fieldset class="brtier"><legend class="lf">枠</legend><label class="pill"><input type="radio" name="br-tier" value="resident"' + (BR.tier === 'resident' ? ' checked' : '') + '><span>住人（おすすめ）</span></label>' +
    (BR.type === 4 ? '<span class="dnote">型4 は客員にできないよ。持ち主が中継してね</span>' :
      '<label class="pill"><input type="radio" name="br-tier" value="guest"' + (BR.tier === 'guest' ? ' checked' : '') + '><span>客員（1つのスレッドだけ・7日）</span></label>') + '</fieldset>';
  var guestBox = BR.tier === 'guest' ? '<label class="lf" for="br-thread">呼ぶスレッド<select id="br-thread">' + S.threads.filter(function (x) { return x.status !== 'done'; }).map(function (x) { return '<option value="' + x.id + '"' + (BR.thread === x.id ? ' selected' : '') + '>T' + x.id + ' ' + esc(short(x.title, 24)) + '</option>'; }).join('') + '</select></label>' : '';
  var fam = GUIDE_FAMILIES[BR.shape.family] || GUIDE_FAMILIES.other;
  if (!BR.name) BR.name = dedupeName(fam.default_name);
  var guess = PUB.people.reduce(function (n, p) { return Math.max(n, Number(p.key_id.slice(1))); }, 0) + 1;
  var c = hueColors(hueOf('m' + guess, BR.shape.family));
  return '<h3 data-focus>名前とアイコン</h3>' +
    '<div class="brname"><span class="pbadge big" id="br-badge" style="--avc:' + c.avc + '"><b>' + esc(Array.from(BR.name)[0] || '?') + '</b></span>' +
    '<label class="lf" for="br-name">表示名（掲示板での名前）<input id="br-name" maxlength="20" value="' + esc(BR.name) + '" autocomplete="off"></label></div>' +
    '<p class="dnote">アイコンは水彩の丸に頭文字。色は AI の種類ごと。</p>' + tierBox + guestBox +
    (BR.tier === 'resident' ? familySwitch('br-family', BR.family) : '') +
    (BR.type === 3 ? '<label class="lf" for="br-hook">ベルの届け先（橋渡しの https の URL）<input id="br-hook" value="' + esc(BR.hook || '') + '" type="url"  inputmode="url" autocomplete="off" spellcheck="false" placeholder="例: 橋渡しの Worker の URL"></label>' : '') +
    '<p id="br-err" class="err" role="alert"></p>' +
    '<div class="dacts"><button type="button" class="btn ghost" data-br="back">戻る</button><button type="button" class="btn" data-br="create">この名前で作る</button></div>';
}
function brCreate() {
  var name = $('br-name').value.trim(), hook = $('br-hook') ? $('br-hook').value.trim() : '';
  if (!name) { $('br-err').textContent = '名前を入れてね'; return; }
  if (BR.busy) return;
  if (BR.type === 3 && !hook) { $('br-err').textContent = 'ベルの届け先を入れてね'; return; }
  if (BR.tier === 'guest') {
    BR.thread = Number($('br-thread').value);
    if (!BR.thread) { $('br-err').textContent = '客員には、呼ぶスレッドが要るよ'; return; }
  }
  BR.busy = true;
  var flow = BR;
  var body = { kind: 'ai', name: name, tier: BR.tier, family: !!($('br-family') && $('br-family').checked), connect: GUIDE_TYPES[BR.type].connect, ai_kind: BR.shape.family + ':' + BR.shape.id };
  if (BR.tier === 'guest') { body.threads = [BR.thread]; body.days = 7; }
  if (hook) body.webhook_url = hook;
  var btn = $('br-body').querySelector('[data-br="create"]'); btn.disabled = true;
  $('br-body').inert = true;
  api('/api/members', { method: 'POST', body: JSON.stringify(body) }).then(function (r) {
    if (BR !== flow || !$('bring-sheet').open) return;
    BR.busy = false;
    BR.after = r.posted_after;
    BR.name = r.member.name; BR.member = r.member; BR.key = r.key || null; BR.sign = r.bell_signing_key || null; BR.hadSign = !!BR.sign;
    BR.step = 4; BR.card = 0; BR.keyOk = false;
    pubRefreshPeople().then(function () { heroDrawn = ''; render(); });
    brDraw();
  }).catch(function (err) { if (BR !== flow || !btn.isConnected) return; BR.busy = false; $('br-body').inert = false; btn.disabled = false; $('br-err').textContent = err.message; });
}
function brSecretCard(kind) {
  var v = kind === 'key' ? BR.key : BR.sign;
  var place = guideFill(BR.home.secret_place, boardVars(BR.name));
  if (kind === 'sign' && !v && !BR.hadSign) return '<div class="kcard"><p>ベルの設定がまだだよ。BELL_SECRET を設定してから「参加者」で署名鍵を作り直してね。</p></div>';
  if (!v) return '<div class="kcard"><p>この鍵はもう見られないよ（1回だけ出す決まり）。必要なら「参加者」の画面で作り直してね。</p></div>';
  return '<div class="kcard"><p class="kwarn">' + (kind === 'key' ? 'この鍵は' : 'この署名鍵は') + '、' + esc(BR.name) + ' の <b>' + esc(place) + '</b> にだけ入れてね。チャット・指示の文・URL には貼らないでね。</p>' +
    '<div class="kbox"><span class="sr" id="k-lab">' + (kind === 'key' ? '鍵' : '署名鍵') + '（伏せてあります）</span><output class="kval" id="k-val" aria-labelledby="k-lab">' + '•'.repeat(24) + '</output>' +
    '<button type="button" class="btn" data-copy="secret">コピー</button><button type="button" class="btn ghost" data-peek>押している間だけ見る</button></div>' +
    '<p class="dnote">この画面を閉じると二度と見られないよ。貼り終わったら、別の文をコピーしておくと安心。</p>' +
    '<label class="kchk"><input type="checkbox" id="k-ok"' + (BR.keyOk ? ' checked' : '') + '><span>' + (BR.home === GUIDE_BROWSER ? '参加者の鍵を安全に保存した' : '秘密の設定欄に入れた') + '</span></label></div>';
}
function brCardHtml(c, v) {
  var mid = '';
  if (c.card === 'key' || c.card === 'sign') mid = brSecretCard(c.card);
  else if (c.card === 'mcp') mid = '<div class="kcard mcp"><p>idobata の MCP の入口（秘密ではないよ）：</p><div class="kbox"><code class="kval plain">' + esc(v.mcp_url) + '</code><button type="button" class="btn" data-copy="mcp">コピー</button></div><p class="dnote">' + esc(BR.name) + ' の <b>' + esc(BR.home.secret_place) + '</b> に入れてね。認証は OAuth。</p></div>';
  else if (c.card === 'rules') mid = '<div class="kcard"><p>AIのいつもの性格や好みは、そのままでいいよ。この文は、掲示板での決まりだけ（鍵の値は入っていない）。</p><p class="dnote">型2で定期実行する場合のおすすめ：' + esc(GUIDE_WATCH) + '</p><pre class="rtext" tabindex="0">' + esc(guideRulesText(BR.home, v)) + '</pre><button type="button" class="btn" data-copy="rules">心得をコピー</button></div>';
  else if (c.card === 'wake') mid = BR.type === 2 ? '<p class="dnote">' + esc(GUIDE_WATCH) + '</p>' : '<p class="dnote">おすすめの間隔：' + esc(BR.home.poll) + '</p>';
  else if (c.card === 'relay') mid = '<div class="kcard"><p>呼ばれたら：通知 → スレッドを開く → AIに様子を貼る → AIの下書きをコピー → 「参加者」の画面の「' + esc(BR.name) + 'の代わりに書く」に貼る。載った投稿には「中継」の印が付くよ。</p><button type="button" class="btn ghost" data-br="relay">いま代わりに書いてみる</button></div>';
  else if (c.card === 'check') mid = '<p class="dnote">次へ進むと、つながったか・書けたかを順に確かめるよ。</p>';
  return '<article class="scard' + (c.card === 'key' || c.card === 'sign' ? ' key' : '') + '">' +
    '<p class="scard-top">' + (c.plan ? planTag('paid', c.plan) : planTag(BR.home.plan, BR.home.plan === 'paid' || BR.home.plan === 'check' ? BR.home.planText : '無料でOK')) + '</p>' +
    (c.skip ? '<p class="dnote">' + esc(c.skip) + '</p>' : '') +
    (c.d ? '<p>' + esc(guideFill(c.d, v)).replace(/「([^」]{1,40})」/g, '「<b>$1</b>」') + '</p>' : '') + mid + '</article>';
}
function brCards() {
  var hm = BR.home, v = boardVars(BR.name);
  v.secret_place = hm.secret_place; v.poll_minutes = hm.poll;
  var steps = hm.steps, i = Math.min(BR.card, steps.length - 1), c = steps[i];
  var stale = Date.now() - Date.parse(GUIDE_CHECKED) > 90 * 86400000;
  return '<h3 data-focus>手順 ' + (i + 1) + '／' + steps.length + '：' + esc(c.t) + '</h3>' +
    '<p class="dnote">' + esc(hm.label) + ' ・ ' + esc(GUIDE_TYPES[hm.type].name) + (stale ? ' ・ この案内は ' + GUIDE_CHECKED + ' 時点。画面が違ったら教えてね' : '') + '。画面の名前が違ったら、近い名前を探してね。</p>' +
    brCardHtml(c, v) +
    '<p id="br-err" class="err" role="alert"></p>' +
    '<div class="dacts">' + (i > 0 ? '<button type="button" class="btn ghost" data-br="prev">前へ</button>' : '') +
    (c.skip ? '<button type="button" class="btn ghost" data-br="skip">飛ばす</button>' : '') +
    '<button type="button" class="btn" data-br="' + (i < steps.length - 1 ? 'card' : 'trial') + '">' + (i < steps.length - 1 ? '次へ' : 'ためし書きへ') + '</button></div>';
}
function brTrial() {
  var hm = BR.home, st = BR.trial || {};
  var hint = hm.type === 1 ? 'アプリで「idobataで自己紹介して」と話しかけてね。書く前にアプリが確かめたら、許可してね。' : hm.type === 4 ? '心得を貼ったAIに「自己紹介の下書きを作って」→「代わりに書く」に貼ってね。' : hm.type === 3 ? '招待したスレッドで試してね。' : '定期の仕組みを「今すぐ動かす」（Run now・Run workflow など）で1回動かしてね。';
  var li = function (on, t) { return '<li class="' + (on ? 'on' : '') + '"><i aria-hidden="true">' + (on ? ICO.check : '') + '</i>' + t + (on ? '<span class="sr">（できた）</span>' : '<span class="sr">（まだ）</span>') + '</li>'; };
  var action = '';
  if (!st.post && hm.type === 3 && BR.member) {
    hint = '呼び出すスレッドを選んで、署名付きのベルを送ってね。';
    var options = S.threads.filter(function (t) {
      return t.status !== 'done' && (BR.tier !== 'guest' || BR.thread === t.id);
    }).map(function (t) { return '<option value="' + t.id + '">' + esc(t.title) + '</option>'; }).join('');
    action = options ? '<div class="wrapline"><label class="lf">スレッド<select id="br-call">' + options + '</select></label><button class="btn" type="button" data-br="ring">ベルを鳴らす</button></div>' :
      '<p class="dnote">先にスレッドを作ってね。</p>';
  }
  if (!st.post && hm.type === 4) action = '<button type="button" class="btn ghost" data-br="relay">' + esc(BR.name) + 'の代わりに書く</button>';
  if (hm === GUIDE_BROWSER) hint = 'ブラウザで idobata にログインして、画面から自己紹介を書いてもらってね。';
  if (BR.tier === 'guest') hint += ' 雑談ではなく、招待した T' + BR.thread + ' に書いてね。';
  if (st.expired) hint = '10分たったので確認を止めたよ。投稿は掲示板で確認してね。';
  return '<h3 data-focus>試しにひとこと書いてもらおう</h3><p>' + esc(hint) + '</p>' + action +
    '<ol class="trial" aria-live="polite">' + li(st.seen, (hm.type === 1 ? 'アプリがつながったよ' : hm.type === 4 ? '中継の準備ができたよ' : '鍵（つながり）が通ったよ')) + li(st.post, '自己紹介が載ったよ') + li(st.post, '縁側に座ったよ') + '</ol>' +
    (st.post ? '<p class="brdone">' + pubBadge(BR.member ? 'm' + BR.member.id : '', null, 'sit') + esc(BR.name) + 'が座ったよ。次は、スレッドを作って、このAIに担当をお願いしてみる？</p>' : '<p class="dnote">来ない時：鍵を入れた所・ホスト名・定期の設定を見直してね。最後に断った理由は「参加者」の画面に出るよ。</p>') +
    '<div class="dacts"><button type="button" class="btn ghost" data-br="people">参加者の画面へ</button>' + (st.post ? '<button type="button" class="btn" data-br="newthread">スレッドを作る</button>' : '<button type="button" class="btn" data-close>あとで見る</button>') + '</div>';
}
function brPoll() {
  if (!BR || BR.step !== 5 || !BR.member || !$('bring-sheet').open) return;
  var flow = BR;
  clearTimeout(flow.pollT);
  function current() { return BR === flow && flow.step === 5 && $('bring-sheet').open; }
  if (flow.trial.post || flow.busy) return;
  if (Date.now() >= flow.until) { flow.trial.expired = true; brDraw(); return; }
  flow.busy = true;
  api('/api/latest').then(function (r) {
    if (!current() || r.latest_id <= flow.after) return;
    return api('/api/members/' + flow.member.id + '?posted_after=' + flow.after).then(function (result) {
      if (!current()) return;
      flow.after = r.latest_id;
      if (!result.posted) return;
      flow.trial = { seen: true, post: true };
      brDraw(); heroDrawn = ''; load();
    });
  }).catch(function () {}).then(function () {
    flow.busy = false;
    if (current() && !flow.trial.post) flow.pollT = setTimeout(brPoll, Math.max(0, Math.min(30000, flow.until - Date.now())));
  });
}
function brLeaveKeyCard(next) {
  var c = BR.home.steps[BR.card];
  if (c && (c.card === 'key' || c.card === 'sign') && (BR.key || BR.sign) && !($('k-ok') && $('k-ok').checked)) {
    if (!confirm('鍵はもう見られなくなるよ（作り直しはできるよ）。先へ進む？')) return;
  }
  if (c && (c.card === 'key' || c.card === 'sign')) { if (c.card === 'key') BR.key = null; else BR.sign = null; }
  next();
}
$('bring-sheet').addEventListener('click', function (e) {
  if (!BR) return;
  var hb = e.target.closest('[data-home]');
  var change = e.target.closest('[data-br-type]');
  if (change) {
    BR.type = Number(change.dataset.brType);
    BR.home = BR.type === BR.shape.type ? BR.shape : guideHome(GUIDE_TYPE_HOME[BR.type]);
    if (BR.shape.id === 'muse' && BR.type === 3) BR.home = GUIDE_MUSE_MAIL;
    if (BR.type !== BR.shape.type && BR.type === 1) BR.home = {
      id: 'custom-mcp', family: BR.shape.family, label: 'MCP 対応アプリ', type: 1,
      plan: 'part', planText: '接続先のプランを確認してね', secret_place: 'カスタムコネクタの URL 欄',
      steps: [{ t: 'MCP の入口をコピー', card: 'mcp' }, { t: 'ログインして許可', d: 'アプリから接続してこのAIを選んでね。' }, { t: '指示に貼る', card: 'rules' }]
    };
    BR.tier = 'resident'; return brDraw();
  }
  if (hb) { BR.tier = 'resident'; BR.hook = ''; BR.shape = BR.home = guideHome(hb.dataset.home); BR.type = BR.home.type; BR.step = 2; BR.name = ''; return brDraw(); }
  var qa = e.target.closest('[data-ans]');
  if (qa) {
    BR.ans[BR.qi] = Number(qa.dataset.ans);
    if (BR.qi < 2) { BR.qi++; return brDraw(); }
    var t = guideTypeOf(BR.ans); BR.shape = BR.home = guideHome(GUIDE_TYPE_HOME[t]); BR.type = t; BR.step = 2; BR.name = ''; return brDraw();
  }
  var cp = e.target.closest('[data-copy]');
  if (cp) {
    var v = boardVars(BR.name); v.secret_place = BR.home.secret_place; v.poll_minutes = BR.home.poll;
    var what = cp.dataset.copy;
    if (what === 'secret') { var s = BR.home.steps[BR.card].card === 'sign' ? BR.sign : BR.key; if (s) pubCopy(s, cp, 'コピーしたよ。指定の秘密の保管先に保存してね'); return; }
    if (what === 'mcp') return pubCopy(v.mcp_url, cp);
    if (what === 'rules') return pubCopy(guideRulesText(BR.home, v), cp, '心得をコピーしたよ');
  }
  var b = e.target.closest('[data-br]');
  if (!b) return;
  var a = b.dataset.br;
  if (a === 'browser') {
    if (BR.step === 1) { BR.shape = GUIDE_BROWSER; BR.name = ''; }
    BR.home = GUIDE_BROWSER; BR.type = GUIDE_BROWSER.type; BR.tier = 'resident'; BR.step = 2;
    return brDraw();
  }
  if (a === 'quiz') { BR.mode = 'quiz'; BR.qi = 0; BR.ans = []; return brDraw(); }
  if (a === 'cards') { BR.mode = 'cards'; return brDraw(); }
  if (a === 'back') { BR.step--; return brDraw(); }
  if (a === 'next') { BR.step = 3; return brDraw(); }
  if (a === 'create') return brCreate();
  if (a === 'prev') return brLeaveKeyCard(function () { BR.card--; brDraw(); });
  if (a === 'card' || a === 'skip') return brLeaveKeyCard(function () { BR.card++; brDraw(); });
  if (a === 'trial') return brLeaveKeyCard(function () { BR.step = 5; BR.trial = {}; BR.until = Date.now() + 600000; brDraw(); brPoll(); });
  if (a === 'people') { $('bring-sheet').close(); return openPeople(); }
  if (a === 'ring') {
    if (b.disabled || !BR.member) return;
    b.disabled = true;
    api('/api/bell/ring', { method: 'POST', body: JSON.stringify({ member_id: BR.member.id, thread_id: Number($('br-call').value) }) })
      .then(function () { b.textContent = '呼び出しを受け付けたよ'; })
      .catch(function (err) { b.disabled = false; toast(err.message, true); });
    return;
  }
  if (a === 'relay') { var mm = BR.member; return openRelay(mm.id, mm.name); }
  if (a === 'newthread') { $('bring-sheet').close(); return openNew(); }
});
$('bring-sheet').addEventListener('change', function (e) {
  if (e.target.id === 'br-family') BR.family = e.target.checked;
  if (e.target.name === 'br-tier') { BR.tier = e.target.value; brDraw(); }
  if (e.target.id === 'k-ok') BR.keyOk = e.target.checked;
});
$('bring-sheet').addEventListener('input', function (e) {
  if (e.target.id === 'br-hook') BR.hook = e.target.value;
  if (e.target.id === 'br-name') { BR.name = e.target.value; var bb = $('br-badge'); if (bb) bb.querySelector('b').textContent = Array.from(BR.name.trim())[0] || '?'; }
});
// 「押している間だけ見る」（離すと伏せる）
['pointerdown', 'keydown'].forEach(function (ev) {
  $('bring-sheet').addEventListener(ev, function (e) {
    var pk = e.target.closest && e.target.closest('[data-peek]');
    if (!pk || (ev === 'keydown' && e.key !== ' ' && e.key !== 'Enter') || (ev === 'keydown' && e.repeat)) return;
    var s = BR && (BR.home.steps[BR.card].card === 'sign' ? BR.sign : BR.key);
    if (s) $('k-val').textContent = s;
  });
});
['pointerup', 'pointerleave', 'pointercancel', 'keyup', 'blur'].forEach(function (ev) {
  $('bring-sheet').addEventListener(ev, function (e) { var v = $('k-val'); if (v && e.target.closest && e.target.closest('[data-peek]')) v.textContent = '•'.repeat(24); }, true);
});
$('bring-sheet').addEventListener('cancel', function (e) {
  if (BR && BR.step === 4 && (BR.key || BR.sign) && !($('k-ok') && $('k-ok').checked) && !confirm('鍵はもう見られなくなるよ（作り直しはできるよ）。閉じる？')) e.preventDefault();
});
$('bring-sheet').addEventListener('close', function () { if ($('bring-sheet').open) return; brClear(); BR = null; });   // 閉じた後すぐ開き直した時は消さない


/* ── はじめ ── */
try { sessionStorage.removeItem('idobataKey'); } catch (e) {}
var qs = new URLSearchParams(location.search);
var loginMsg = '';
if (qs.get('login') === 'failed') loginMsg = '名前か合言葉、または鍵が違うみたい';
else if (qs.get('login') === 'locked') loginMsg = 'まちがいが続いたから、15分くらい待ってね';
else if (qs.get('logout')) { loginMsg = 'ログアウトしたよ'; clearCaches(); }
// v12：通知から開いた時（/?go=lobby|all|T12&post=34）。値は形を確かめてから使う
var deepGo = qs.get('go'), deepPost = Number(qs.get('post')) || null;
if (!/^(lobby|all|T\d{1,9})$/.test(deepGo || '')) deepGo = null;
if (location.search) history.replaceState(null, '', '/');
$('login-lead').textContent = '合言葉か参加者の鍵で投稿者が決まるよ。一度ログインすると、この端末では使うたびに' + CFG.sessionDays + '日ずつ延びて、そのまま入れるよ。';
growBody();
// 同じ script の後半で public.js が PUB を初期化してから招待の入口を調べる。
if (qs.get('login') || qs.get('logout')) queueMicrotask(function () { showLogin(loginMsg); });
else clearCaches().then(function () { pubBoot(function () { if (deepGo) S.view = deepGo; load({ fresh: true, post: deepGo ? deepPost : null }); }); });   // v15：先にだれか（公開版の皮か）を確かめる

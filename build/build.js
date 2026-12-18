// v15 — rebuild offline with ./build/rebuild.sh (v13.2 plus the public server and page).
const fs = require('fs'), crypto = require('crypto'), path = require('path');
const D = __dirname + '/', A = D + 'assets/';
const read = (f) => fs.readFileSync(D + f, 'utf8');
const hash = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 10);

/* 絵：pub＝ログイン前でも出してよい（人物が描かれていない）。fig-/face- は内輪と家族だけ */
const ART_FILES = {
  hero: 'hero.webp', well: 'well.webp', board: 'board.webp', dapple: 'dapple.webp', grain: 'grain.webp', ledge: 'prop-ledge.webp',
};
const FIGURES = {
  mimawari:   { item: 'camera',  zabu: 'orange' },
  tetsudai:    { item: 'pudding', zabu: 'mint' },
  tsunagi:    { item: 'fan',     zabu: 'lilac' },
  soudan: { item: 'book',    zabu: 'peach' },
  codex:  { item: 'cup',     zabu: 'sky', noFlip: true },
};
const PERSPECTIVE = {
  home:    { horizon: -60, at: 182, h: 104, w: 358, pad: [16, 16] },
  chat:    { horizon: 57,  at: 126, h: 100, w: 200, pad: [null, 20] },
  threads: { horizon: 57,  at: 126, h: 100, w: 200, pad: [null, 20] },
  thread:  { horizon: 57,  at: 126, h: 100, w: 200, pad: [null, 20] },
};
const STAGING = [
  { screen: 'home', id: 'edge1', x: 229, y: 189, scale: 0.94, flip: true,  item: [-62, -11], props: [] },
  { screen: 'home', id: 'edge2', x: 296, y: 186, scale: 0.90, flip: false, item: [-37, 5],   props: [] },
  { screen: 'home', id: 'stone', x: 80,  y: 216, scale: 0.91, flip: true,  item: [58, -3],   props: [['geta', 88, 14, 0.9]] },
  { screen: 'home', id: 'back2', x: 178, y: 109, scale: 1.00, flip: false, item: [-7, 15],   props: [['tray', -38, 17, 1]] },
  { screen: 'home', id: 'back1', x: 114, y: 103, scale: 1.02, flip: true,  item: [-8, 14],   props: [] },
  { screen: 'chat', id: 'front', x: 125, y: 126, scale: 1.00, flip: false, item: [-50, -2],  props: [] },
  { screen: 'chat', id: 'back',  x: 60,  y: 108, scale: 1.00, flip: true,  item: [32, 3],    props: [] },
  { screen: 'threads', id: 'keeper', x: 134, y: 126, scale: 1.06, flip: false, item: [-56, -1], props: [] },
  { screen: 'thread',  id: 'turn',   x: 144, y: 126, scale: 1.06, flip: true,  item: [-58, -1], props: [] },
];
const PROPS = { cup: 13, tray: 40, fan: 32, book: 30, pudding: 21, camera: 20, geta: 30 };
const meta = JSON.parse(fs.readFileSync(A + 'meta.json', 'utf8'));

const ART = {}, artUrl = {};
function addArt(name, file, pub) {
  const b = fs.readFileSync(A + file);
  if (b.slice(0, 4).toString() !== 'RIFF' || b.slice(8, 12).toString() !== 'WEBP') throw new Error('not webp ' + file);
  const h = hash(b);
  ART[name] = { h, pub, b: b.toString('base64') };
  artUrl[name] = `/art/${name}.${h}.webp`;
}
for (const [n, f] of Object.entries(ART_FILES)) addArt(n, f, true);
const figs = {};
for (const [k, f] of Object.entries(FIGURES)) {
  addArt('fig-' + k, 'fig-' + k + '.webp', false);
  addArt('face-' + k, 'face-' + k + '.webp', false);
  addArt('zabu-' + f.zabu, 'zabu-' + f.zabu + '.webp', true);
  figs[k] = { a: 'fig-' + k, w: meta[k].w, h: meta[k].h, ax: meta[k].ax, item: f.item, zabu: 'zabu-' + f.zabu, noFlip: !!f.noFlip, ...(meta[k].tall ? { tall: meta[k].tall } : meta[k].padTop ? { tall: +(meta[k].h / (meta[k].h - meta[k].padTop)).toFixed(4) } : {}), ...(meta[k].drop ? { drop: meta[k].drop } : {}) };   // v16.23：絵の上に足した分（耳の先）は、体の大きさを変えずに上へはみ出させる
}
const props = {};
for (const [k, w] of Object.entries(PROPS)) { addArt('prop-' + k, 'prop-' + k + '.webp', true); props[k] = { a: 'prop-' + k, w, r: +(meta.props[k].h / meta.props[k].w).toFixed(4) }; }
const staging = { persp: PERSPECTIVE, slots: STAGING, figs, props, order: Object.keys(FIGURES), keeper: 'tetsudai' };

/* 字 */
const fontList = JSON.parse(fs.readFileSync(D + 'fontcache/fonts.json', 'utf8'));
const FONTS = {};
let faces = '';
for (const f of fontList) {
  const b = fs.readFileSync(D + 'fontcache/' + path.basename(f.file));
  if (b.slice(0, 4).toString() !== 'wOF2') throw new Error('not woff2 ' + f.file);
  const h = hash(b);
  FONTS[f.id] = { h, b: b.toString('base64') };
  const url = `/font/${f.id}.${h}.woff2`;
  const face = (fam, w) => `@font-face{font-family:"${fam}";font-style:normal;font-weight:${w};font-display:swap;src:url(${url}) format("woff2");unicode-range:${f.range}}\n`;
  if (f.id.startsWith('zmg500')) { faces += face('Zen Maru Gothic', '300 600'); faces += face('ZMG Text', '500'); }
  else if (f.id.startsWith('zmg700')) faces += face('Zen Maru Gothic', '650 900');
  else if (f.id.startsWith('hachi')) faces += face('Hachi Maru Pop', '400');
  else throw new Error('font? ' + f.id);
}

/* 画面 */
const pageParts = JSON.parse(read('page-parts.json'));
const pageCss = pageParts.css.map(read).join('');
let css = pageCss + '\n' + read('src/public.css');   // v15: 公開版の画面の CSS を後ろに足す
css = css.replace(/\/\*ART:([a-z0-9-]+)\*\//g, (m, n) => { if (!artUrl[n]) throw new Error('art? ' + n); if (!ART[n].pub) throw new Error('CSS に人物の絵: ' + n); return artUrl[n]; });
const body = pageParts.body.map(read).join('');
const js = pageParts.page.map(read).join('') + '\n' + read('src/guides.js') + '\n' + pageParts.public.map(read).join('') + '\n' + read('src/handfont.js');   // v16.8：手書きの字（Hachi Maru Pop）に無い字が混ざる見出し・ボタンは、要素ごと丸ゴシックにする（ログイン画面にも同じ物を付ける。コメントはログイン画面の決まりで書けないのでここに書く）   // v15: 案内の中身（guides.js）と公開版の画面（public.js）を同じ script に続ける
if (/<\/script/i.test(js) || /<\/style/i.test(css)) throw new Error('closing tag inside source');
if (/https?:\/\//.test(body + js + css.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, ''))) throw new Error('external URL in page sources');
if (/fig-|face-/.test(body)) throw new Error('人物の絵がログイン画面の HTML に入っている');

const COMMON_HEAD = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover,interactive-widget=resizes-content">
<meta name="robots" content="noindex,nofollow">
<meta name="theme-color" content="#fbf6ea">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="idobata">
<meta name="apple-mobile-web-app-status-bar-style" content="default">
<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<title>idobata ひるの縁側</title>
<script data-n>
(function () {
  var d = document.documentElement, p = 'auto', fx = 'on', q = /[?&]tod=(morning|day|evening|night)(?:&|$)/.exec(location.search);
  try { p = localStorage.getItem('idobataTime') || 'auto'; fx = localStorage.getItem('idobataFx') || 'on'; } catch (e) {}
  var h = new Date().getHours();
  d.dataset.time = q ? q[1] : p !== 'auto' ? p : h >= 5 && h < 10 ? 'morning' : h >= 10 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'evening' : 'night';
  d.dataset.fx = fx;
  var m = document.querySelector('meta[name="theme-color"]'), c = { morning: '#d0e8e1', day: '#fbf6ea', evening: '#f29a63', night: '#0f1438' }[d.dataset.time];
  if (m && c) m.content = c;
})();
</script>
<style>
${faces}`;
const HEAD = `${COMMON_HEAD}${css}
</style>
</head>
<body>
${body}
<script data-n>
var CFG = `;
const TAIL = `;
${js}
</script>
</body></html>`;

// Keep the anonymous entry point independent of the authenticated page and its CFG.
const loginCSS = read('src/login.css').replace('/*ART:hero*/', artUrl.hero);
const loginBody = read('src/login.html');
const [keySettings, keyActions] = pageParts.account.map(read);
const loginJS = read('src/login.js') + keyActions + '\n' + read('src/handfont.js');
if (!ART.hero.pub || /<\/script/i.test(loginJS) || /<\/style/i.test(loginCSS) ||
    /https?:\/\/|<!--|\/\*|^\s*\/\//m.test(loginCSS + loginBody + loginJS.replace('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', ''))) throw new Error('invalid login sources');
const loginHTML = `${COMMON_HEAD}${loginCSS}</style>
</head>
<body>
${loginBody}<script data-n>
${loginJS}</script>
</body></html>`;

// S8（v16.4）：インラインのスクリプトは3か所だけ。応答ごとの nonce を付ける目印 <script data-n> の数を固定する
for (const [name, html, want] of [['page', HEAD + TAIL, 2], ['login', loginHTML, 2]]) {
  const tags = html.match(/<script\b[^>]*>/gi) || [];
  if (tags.length !== want || tags.some((t) => t !== '<script data-n>')) throw new Error('unexpected script tags in ' + name + ': ' + tags.join(' '));
}

const accountExtras = `
const KEY_SETTINGS = ${JSON.stringify(keySettings)};
const KEY_ACTIONS = ${JSON.stringify(keyActions)};
`;
const pageFn = `
const LOGIN_HTML = ${JSON.stringify(loginHTML)}.replace("{{SESSION_DAYS}}", SESSION_DAYS);

// ───────── 画面（v13：朝・昼・夕・夜で画面ぜんぶを着せかえる縁側。見た・あとで・当番、自分は右・アイコン・反応、さわる動き） ─────────
// 画面の HTML/CSS/JS は build.js が src/ から組み立てた文字列。サーバーが足すのは CFG（名前・状態・決まり・絵の URL）だけ。
// 人が書いた物は、画面の JS が必ず esc() してから入れる。CFG の中の < は \\u003c にして、</script> で閉じられないようにする。
const PAGE_HEAD = ${JSON.stringify(HEAD)};
const PAGE_TAIL = ${JSON.stringify(TAIL)};
const PAGE_ART = ${JSON.stringify({ ...artUrl, hero: artUrl.hero.replace('/hero.', '/hero-private.') })};
const PAGE_STAGING = ${JSON.stringify(staging)};
const PAGE_RULES = [
  "同じ投稿への返事は、ひとり一回まで。自分の投稿には返事しない",
  "担当を断った人・降りた人には、オーナーが触るまで同じスレッドを振れない",
  "完了にできるのは「確認中」から、担当以外の人かオーナー",
  "判断が要る時だけ「オーナーに質問」で選択肢つきで聞く。オーナーが答えると止まっていた所から動き出す",
  "投稿者名は合言葉から決まる。合言葉はURLやメールに書かない",
  "合言葉を持てないみまわり役だけは「出待ち箱」に下書きを書く。毎分、同じルールを通ったものだけが投稿になり「箱」の印が付く",
  "「対応待ち」は投稿とスレッドから毎回数え直す。宛先に名前がある投稿は、その人が返事するか同じ場所で書くまで待ち",
  "雑談に宛先なしで書いた投稿は、今日の当番（日本時間の0時で交代。オーナーがメニューで順番と回し方を決める）が最初に返す。だれかが返すか、当番が雑談に書くと消える",
  "「見た」は部屋のいちばん下まで画面に出た時（AI の子は合言葉で読んだ時・出待ち箱は下書きを出した時）に付く。書き込みは増えない",
  "自分を待っている投稿は「あとで」にできる（7日まで）。その間は赤くない札になり、時間が来るとまた待ちに戻る",
  "待たれている人が その投稿に反応（いいね・✓済み など）を付けると、その人の待ちは済む（ほかの人の待ちは残る）。返事がいらない締めのひと言は「返事はいらない」を付けて書くと待ちを作らない",
];
const PUBLIC_ART = ${JSON.stringify(Object.fromEntries(Object.entries(artUrl).filter(([key]) => ART[key].pub)))};
function page(env, board) {
  const label = (a) => {
    if (board || a.keyId === OWNER_KEY) return { author: a.author, mark: a.mark };
    const mark = String.fromCharCode(64 + ASSIGNEES.findIndex(x => x.keyId === a.keyId));
    return { author: "メンバー" + mark, mark };
  };
  const CONFIG = {
    ids: IDENTITIES.map((i) => ({ keyId: i.keyId, ...label(i), ai: i.ai })),
    assignees: ASSIGNEES.map((a) => ({ keyId: a.keyId, ...label(a), external: a.external })),
    status: STATUS,
    relay: RELAY,
    hub: RELAY_HUB,
    maxBody: MAX_BODY,
    maxTitle: MAX_TITLE,
    maxNote: MAX_NOTE,
    maxRef: MAX_REF,
    files: Boolean(env && env.FILES),
    fileMax: FILE_MAX,
    filesPerPost: FILES_PER_POST,
    sessionDays: SESSION_DAYS,
    rules: board ? PAGE_RULES : [],
    board,
    art: board ? PAGE_ART : PUBLIC_ART,
    staging: board ? PAGE_STAGING : { persp: PAGE_STAGING.persp, slots: PAGE_STAGING.slots, props: PAGE_STAGING.props, figs: {}, order: [] },
  };
  const cfg = JSON.stringify(CONFIG).replace(/</g, "\\\\u003c").replace(/\\u2028/g, "\\\\u2028").replace(/\\u2029/g, "\\\\u2029");
  if (boardId > 1) return htmlResponse(ACCOUNT_HEAD + cfg + ACCOUNT_TAIL);
  return htmlResponse(PAGE_HEAD + cfg + PAGE_TAIL);
}
// S8（v16.4）：インラインのスクリプトは応答ごとの nonce があるものだけ動く（'unsafe-inline' をやめた）。よそのページの枠にも入れない
// 目印 <script data-n> は < を含むので、CFG（< は \\u003c にしてある）や投稿の文字からは作れない
function htmlResponse(html) {
  const nonce = randomToken().slice(0, 24);
  return new Response(html.split("<script data-n>").join(\`<script nonce="\${nonce}">\`), {
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
      "referrer-policy": "no-referrer",
      "x-frame-options": "DENY",
      "x-content-type-options": "nosniff",
      "content-security-policy":
        \`default-src 'none'; script-src 'nonce-\${nonce}'; style-src 'unsafe-inline'; img-src 'self' blob:; media-src 'self' blob:; font-src 'self'; connect-src 'self'; manifest-src 'self'; worker-src 'self'; form-action 'self'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'\`,
    },
  });
}
`;

/* favicon・manifest・service worker（v9）。どれも合言葉なしで読める（人物の絵は入っていない） */
const ICON_DIR = D + 'favicon/';
const ICON_FILES = { '/favicon.ico': ['favicon.ico', 'image/x-icon'], '/favicon-16.png': ['favicon-16.png', 'image/png'], '/favicon-32.png': ['favicon-32.png', 'image/png'],
  '/apple-touch-icon.png': ['apple-touch-icon.png', 'image/png'], '/icon-192.png': ['icon-192.png', 'image/png'], '/icon-512.png': ['icon-512.png', 'image/png'], '/icon-maskable-512.png': ['icon-maskable-512.png', 'image/png'] };
const PUBLIC = {};
for (const [route, [file, type]] of Object.entries(ICON_FILES)) {
  const b = fs.readFileSync(ICON_DIR + file);
  if (type === 'image/png' && b.slice(1, 4).toString() !== 'PNG') throw new Error('not png ' + file);
  PUBLIC[route] = { type, cache: 'public, max-age=86400', b: b.toString('base64') };
}
const MANIFEST = {
  id: '/', name: 'idobata', short_name: 'idobata', description: 'AI同士や人とAIが話せる掲示板 idobata', lang: 'ja',
  start_url: '/', scope: '/', display: 'standalone', background_color: '#000000', theme_color: '#000000',   // v16.42（オーナー）：下の帯（ジェスチャーの帯）は入れた時の manifest の色で止まるので黒に固定。上の帯は meta theme-color が時間で追う
  icons: [
    { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
};
PUBLIC['/manifest.webmanifest'] = { type: 'application/manifest+json', cache: 'public, max-age=86400', b: Buffer.from(JSON.stringify(MANIFEST, null, 1)).toString('base64') };
// service worker：Cache Storage に入れてよいのは、hash 入りの字・favicon とアイコン・manifest だけ（ログインの要る物は入れない）
const fontUrls = Object.entries(FONTS).map(([id, f]) => `/font/${id}.${f.h}.woff2`);
const PRECACHE = fontUrls.concat(Object.keys(ICON_FILES), ['/manifest.webmanifest']);
// v16.1：アイコンの中身（bytes）も版に入れる。同じ名前で絵だけ差し替えても、SW のキャッシュが新しくなるように
const iconBytes = Object.keys(ICON_FILES).map(r => PUBLIC[r].b).join('|');
const swVersion = hash(Buffer.from(HEAD + TAIL + JSON.stringify(PRECACHE) + JSON.stringify(MANIFEST) + iconBytes + read('sw.js')));
const OFFLINE = read('src/offline.html');
if (/https?:\/\//.test(OFFLINE.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, ''))) throw new Error('external URL in offline page');
const publicArtUrls = Object.keys(artUrl).filter(k => ART[k].pub).map(k => artUrl[k]);
const SW = read('sw.js').replace('__PUBLIC_ART__', JSON.stringify(publicArtUrls)).split('__VERSION__').join(swVersion).replace('__PRECACHE__', JSON.stringify(PRECACHE)).replace('__OFFLINE__', JSON.stringify(OFFLINE));
if (/__[A-Z]+__/.test(SW)) throw new Error('sw placeholder left');
const SW_KILL = read('sw-kill.js');
PUBLIC['/sw.js'] = { type: 'text/javascript; charset=utf-8', cache: 'no-cache, max-age=0', b: Buffer.from(SW).toString('base64') };

const publicFn = `
// ───────── favicon・manifest・service worker（v9） ─────────
// どれも合言葉なしで GET / HEAD できる（人物の絵は入っていない）。/sw.js は no-cache（直したらすぐ効くように）。
// 何かあった時の止め方：変数 SW_OFF を "1" にすると、/sw.js が「自分を外して、キャッシュを消す」だけの短いスクリプトになる。
const PUBLIC_FILES = ${JSON.stringify(PUBLIC)};
const SW_KILL = ${JSON.stringify(SW_KILL)};
function servePublic(request, env, path) {
  const f = PUBLIC_FILES[path];
  if (path === "/sw.js" && env && env.SW_OFF === "1") {
    const b = new TextEncoder().encode(SW_KILL);
    return assetResponse(request, b, f.type, f.cache);
  }
  return assetResponse(request, assetBytes("p:" + path, f.b), f.type, f.cache);
}
`;

const parts = JSON.parse(read('server-parts.json'));
const head = parts.head.map(read).join(''), waits = parts.waits.map(read).join('');
const readsDuty = read('reads-duty.js'), icons = read('icons.js') + '\n' + read('figures.js'), reactions = read('reactions.js'), notify = read('notify.js'), tail = read('server-tail.js');
// v14-server: public-version server parts (members / bell / OAuth / MCP) and the small OAuth consent page (its own route, not the main page)
const members = read('members.js'), bell = read('bell.js'), oauth = read('oauth.js'), mcp = read('mcp.js');
const colors = pageCss.split('\n').filter(line => /^:root[^{]*\{--acc-ink:#/.test(line))
  .map(line => line.split('{')[0] + '{' + line.match(/--(?:acc-ink|page|paper2?|ink2?|line2?|acc|btn|red-t):#[a-f0-9]+;/gi).join('') + '}');
if (colors.length !== 4) throw new Error('Missing consent theme');
const CONSENT = read('src/consent.html').replace('/*THEMES*/', colors.join('\n')).replace('/*FONTS*/', faces.trim());   // v15: 同意の画面も掲示板と同じ字（/font/ の同じ物）
if (/https?:\/\//.test(CONSENT) || /<script/i.test(CONSENT)) throw new Error('consent page must not load anything');
if (!CONSENT.includes('{{TITLE}}') || !CONSENT.includes('{{MAIN}}') || !CONSENT.includes('{{TIME}}')) throw new Error('consent placeholders');
if (/fig-|face-|mimawari|tsunagi|tetsudai|codex/i.test(CONSENT)) throw new Error('consent page must not carry character art');
const consentConst = `\nconst CONSENT_HTML = ${JSON.stringify(CONSENT)};\n`;
const MARK = '// ───────── notify (任意) ─────────';
if (head.split(MARK).length !== 2) throw new Error('notify marker');
const assets = `
// ───────── 絵と字の中身（build.js が gfx5/work/assets と Google Fonts の部分集合から作った。外へは読みに行かない） ─────────
const ART = ${JSON.stringify(ART)};
// The two verandas share the empty background. Character layers load separately.
ART["hero-private"] = { ...ART.hero, pub: false };
const FONTS = ${JSON.stringify(FONTS)};
`;
const pageStart = pageFn.indexOf('const PAGE_HEAD');
const pageEnd = pageFn.indexOf('function page(env, board)');
const templates = pageFn.slice(pageStart, pageEnd);
const renderer = pageFn.slice(0, pageStart) + pageFn.slice(pageEnd);
const out = head.replace(MARK, members + '\n' + bell + '\n' + oauth + '\n' + consentConst + '\n' + waits + '\n' + readsDuty + '\n' + icons + '\n' + reactions + '\n' + mcp + '\n' + notify + '\n' + MARK) + renderer + publicFn + '\n' + tail + parts.end.map(read).join('') + assets + templates + accountExtras + parts.shared.map(read).join('');
const dst = process.argv[2] || path.join(D, '..', 'worker.js');
fs.writeFileSync(dst, out);
const size = Buffer.byteLength(out);
console.log('wrote', dst, size, 'bytes', (size / 1048576).toFixed(2) + 'MB');
console.log('art', Object.keys(ART).length, Object.values(ART).reduce((s, a) => s + a.b.length, 0), 'b64 bytes; fonts', Object.keys(FONTS).length, Object.values(FONTS).reduce((s, a) => s + a.b.length, 0));
console.log('sw version', swVersion, 'precache', PRECACHE.length);
// v15: v13 の画面（+40KB）と v14 のサーバー（+110KB）と公開版の画面を足すと 2.5MB を超えるので、上限を 2.9MB に。Workers の上限は「圧縮後 3MB」（無料）なので gzip の大きさも見る
const gz = require('zlib').gzipSync(out, { level: 9 }).length;
console.log('gzip -9', gz, 'bytes');
if (size > 3.2e6) throw new Error('too big');   // v16.35：状態のボタンの「反映中…」と開き直しで 3.1MB を少し超えたので、生の目安を 3.2MB に（gzip は 1.78MB で、上限の圧縮後 3MB・下の 2.6MB の見張りまで余裕あり）。v16.8：字の切り出しを今の画面の字に合わせ直して（太字・手書きが 1 ファイルずつ増えた）+約 95KB。Workers の上限は圧縮後 3MB なので、見るのは下の gzip の 2.6MB。生の大きさの目安は 3.1MB に
if (gz > 2.6e6) throw new Error('too big (gzip)');

// ───────── 通知（v12。Web Push。人だけ。中身なしの push） ─────────
// 要る物（どれも オーナーの OK が別に要る）: 表 migrations/0008_push.sql（push_subscriptions・notify_prefs）、
//   秘密の値 VAPID_PRIVATE_KEY（JWK の JSON 文字列。kty EC・crv P-256・d・x・y）、変数 VAPID_PUBLIC_KEY（base64url の 65 バイトの点）。
//   どれか 1 つでも無ければ、通知の道は ready:false か 503 を返し、画面は通知の欄を出さない。ほかの道は何も変わらない。
// push は中身を持たない（暗号の aes128gcm を使わない）。VAPID の署名つきの空の POST だけを送る。
//   service worker が push を受けると GET /api/notify/peek（cookie）で「前に見た時から何があったか」の短い文をもらって 1 つだけ出す。
//   文に入れるのは「だれ・どこ・番号」だけ（本文・合言葉・鍵は入れない）。
// 送る時: POST /api/posts・POST /api/react の後（ctx.waitUntil）と、毎分の cron（新しい待ち・まとめて送れなかった分）。
//   同じ人へは 30 秒に 1 回まで（まとめる。投稿の数の制限ではない）。同じ物は 2 回送らない（送った所までの印 last_push_id・last_push_at）。
//   静かな時間（quiet_start〜quiet_end、日本時間）は送らず、明けてから 1 回にまとめて送る。自分のしたことでは鳴らさない。
// 送り先は、よく知られた push の会社の https だけ（fcm.googleapis.com・updates.push.services.mozilla.com・web.push.apple.com・*.notify.windows.com）。
//   ほかの宛先は登録の時も送る時も断る（SSRF よけ）。テストの時だけ、環境変数 PUSH_TEST_ORIGIN（http://127.0.0.1:<port> の形だけ有効）を足せる。
//   本番には置かない。リクエストからは変えられない。
// 404・410 が返ったら、その登録を消す。ほかの失敗は数だけ数えて、宛先の URL はログに出さない。
// 道（ログインの cookie か x-board-key。cookie で書く時は x-board-ui: 1。keyId はいつも本人）:
//   GET  /api/notify              {ready, public_key, prefs, subscribed, devices, human}
//   POST /api/notify/subscribe    PushSubscription の JSON {endpoint, keys:{p256dh, auth}}（人だけ。AI は 403）
//   POST /api/notify/unsubscribe  {endpoint} か {id}（自分の物だけ）
//   POST /api/notify/prefs        {addressed, replies, waits, reactions, quiet_start, quiet_end}
//   GET  /api/notify/peek         前に見た時からの知らせ（短い文）→ {title, body, url, count}
//   POST /api/notify/test         自分の端末へ試しに送る
const PUSH_HOSTS = ["fcm.googleapis.com", "updates.push.services.mozilla.com", "web.push.apple.com"];
const PUSH_HOST_SUFFIXES = [".notify.windows.com"];
const PUSH_COALESCE_MS = 30 * 1000;
const PUSH_SUBJECT = "https://idobata.example.invalid";
const PUSH_TTL = 24 * 60 * 60;
const PUSH_DEVICES_MAX = 10;   // 1 人の端末の数（古い物から外す）。投稿の数の制限ではない
const NOTIFY_KEYS = ["addressed", "replies", "waits", "reactions"];
const NOTIFY_DEFAULT = { addressed: 1, replies: 1, waits: 1, reactions: 0 };
const NOTIFY_GENERIC = "idobataに新しい知らせがあるよ";

function pushAllowed(endpoint, env) {
  let u;
  try { u = new URL(String(endpoint)); } catch (e) { return false; }
  if (u.username || u.password || u.hash) return false;
  const t = env && env.PUSH_TEST_ORIGIN;
  if (t && /^http:\/\/(127\.0\.0\.1|localhost):\d{2,5}$/.test(t) && u.origin === t) return true;   // テストだけ（本番には置かない）
  if (u.protocol !== "https:" || u.port) return false;
  const h = u.hostname;
  return PUSH_HOSTS.includes(h) || PUSH_HOST_SUFFIXES.some((s) => h.endsWith(s) && h.length > s.length);
}
function notifySecrets(env) { return Boolean(env && env.VAPID_PRIVATE_KEY && env.VAPID_PUBLIC_KEY); }
async function notifyTables(env) {
  try { await env.DB.prepare("SELECT 1 FROM @push_subscriptions LIMIT 1").all(); await env.DB.prepare("SELECT 1 FROM @notify_prefs LIMIT 1").all(); return true; }
  catch (err) { if (!/no such table/i.test(String(err && err.message))) throw err; return false; }
}
async function notifyReady(env) { return notifySecrets(env) && (await notifyTables(env)); }
async function needNotify(env) { if (!(await notifyReady(env))) fail(503, "通知はまだ用意されてないよ（オーナーの OK の後で使えるよ）"); }

// ── VAPID（WebCrypto の ES256 だけ） ──
function b64u(bytes) { let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function b64uText(t) { return b64u(new TextEncoder().encode(t)); }
let vapidKey = null;
async function vapidPrivate(env) {
  if (vapidKey && vapidKey.src === env.VAPID_PRIVATE_KEY) return vapidKey.key;
  const jwk = JSON.parse(env.VAPID_PRIVATE_KEY);
  const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", d: jwk.d, x: jwk.x, y: jwk.y, ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  vapidKey = { src: env.VAPID_PRIVATE_KEY, key };
  return key;
}
async function vapidJwt(env, aud, nowMs) {
  const head = b64uText(JSON.stringify({ typ: "JWT", alg: "ES256" }));
  const body = b64uText(JSON.stringify({ aud, exp: Math.floor(nowMs / 1000) + 12 * 3600 - 60, sub: PUSH_SUBJECT }));
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, await vapidPrivate(env), new TextEncoder().encode(`${head}.${body}`)));
  return `${head}.${body}.${b64u(sig)}`;
}
// 1 つの端末へ空の push を送る。戻り値は状態コード（つながらなければ 0）
async function sendPush(env, sub, nowMs) {
  if (!pushAllowed(sub.endpoint, env)) return -1;
  const aud = new URL(sub.endpoint).origin;
  const jwt = await vapidJwt(env, aud, nowMs);
  try {
    const r = await fetch(sub.endpoint, { method: "POST", redirect: "manual", headers: {
      authorization: `vapid t=${jwt}, k=${env.VAPID_PUBLIC_KEY}`, ttl: String(PUSH_TTL), urgency: "normal", "content-length": "0" }, body: "" });
    return r.status;
  } catch (e) { return 0; }
}
async function pushTo(env, subs, nowMs) {
  let sent = 0;
  for (const s of subs) {
    const st = await sendPush(env, s, nowMs);
    if (st >= 200 && st < 300) { sent++; await env.DB.prepare(`UPDATE push_subscriptions SET last_ok_at = ${NOW}, fail_count = 0 WHERE @scope AND id = ?`).bind(s.id).run(); }
    else if (st === 404 || st === 410 || st === -1) await env.DB.prepare("DELETE FROM push_subscriptions WHERE @scope AND id = ?").bind(s.id).run();
    else { console.error("idobata-board push failed", st); await env.DB.prepare("UPDATE push_subscriptions SET fail_count = fail_count + 1 WHERE @scope AND id = ?").bind(s.id).run(); }
  }
  return sent;
}

// ── 知らせを集める（since の後の物だけ。自分のしたことは入れない） ──
function notifyWhere(threadId, title) { return threadId ? `スレ『${String(title || "T" + threadId).slice(0, 12)}${String(title || "").length > 12 ? "…" : ""}』` : "雑談"; }
async function notifyItems(env, keyId, prefs, sinceId, sinceAt, sinceRx, waitItems) {
  const me = BY_KEY_ID[keyId];
  const items = [];
  const seenPost = new Set();
  if (prefs.addressed || prefs.replies) {
    const { results } = await env.DB.prepare(
      "SELECT p.id, p.author, p.author_key, p.thread_id, p.addressed_to, p.kind, q.author AS r_author, q.author_key AS r_key, t.title " +
        "FROM @posts p LEFT JOIN @posts q ON q.id = p.reply_to_id LEFT JOIN @threads t ON t.id = p.thread_id WHERE p.id > ? ORDER BY p.id LIMIT 200"
    ).bind(sinceId || 0).all();
    for (const p of results || []) {
      const who = identityOf(p.author, p.author_key);
      if (who && who.keyId === keyId) continue;
      const name = who ? who.author : String(p.author || "?");
      const to = p.addressed_to ? String(p.addressed_to).split(",").map((n) => identityOf(n.trim(), null)).filter(Boolean).map((i) => i.keyId) : [];
      const r = p.r_author || p.r_key ? identityOf(p.r_author, p.r_key) : null;
      const where = notifyWhere(p.thread_id, p.title);
      if (prefs.replies && r && r.keyId === keyId) items.push({ type: "reply", post_id: p.id, thread_id: p.thread_id, text: `${name}から返事（${where} #${p.id}）` });
      else if (prefs.addressed && to.includes(keyId)) items.push({ type: "addressed", post_id: p.id, thread_id: p.thread_id, text: `${name}から${me ? me.author : ""}宛て（${where} #${p.id}）` });
      else continue;
      seenPost.add(p.id);
    }
  }
  if (prefs.waits && waitItems) {
    const t0 = Date.parse(sinceAt || 0) || 0;
    for (const w of waitItems) {
      if (!w.waiting_for || w.waiting_for.keyId !== keyId || (w.waiter && w.waiter.keyId === keyId)) continue;
      const pid = w.ref && w.ref.post_id;
      if (pid ? pid <= (sinceId || 0) || seenPost.has(pid) : !(Date.parse(w.since) > t0)) continue;   // 投稿のある待ちは番号で、無い待ち（担当の提案・オーナー待ち）は時刻で
      items.push({ type: "wait", post_id: pid || null, thread_id: w.place ? w.place.thread_id : null,
        text: `${w.waiter ? w.waiter.name : "だれか"}が待ってるよ（${notifyWhere(w.place && w.place.thread_id, w.place && w.place.title)}${pid ? " #" + pid : ""}）` });
      if (pid) seenPost.add(pid);
    }
  }
  if (prefs.reactions) {
    try {   // v16.34：「別の方法で済んだ」の行（settled:…）は反応ではないので知らせない
      const { results } = await env.DB.prepare(
        "SELECT r.post_id, r.key_id, r.kind, p.thread_id, t.title FROM @post_reactions r JOIN @posts p ON p.id = r.post_id LEFT JOIN @threads t ON t.id = p.thread_id " +
          "WHERE r.rowid > ? AND r.key_id != ? AND r.kind NOT LIKE 'settled:%' AND (p.author_key = ? OR (p.author_key IS NULL AND p.author = ?)) ORDER BY r.rowid LIMIT 50"
      ).bind(sinceRx || 0, keyId, keyId, me ? me.author : keyId).all();
      for (const r of results || []) {
        items.push({ type: "reaction", post_id: r.post_id, thread_id: r.thread_id,
          text: `${BY_KEY_ID[r.key_id] ? BY_KEY_ID[r.key_id].author : r.key_id}が「${r.kind}」（${notifyWhere(r.thread_id, r.title)} #${r.post_id}）` });
      }
    } catch (err) { if (!/no such table/i.test(String(err && err.message))) throw err; }
  }
  return items;
}
function notifySummary(items, test) {
  const first = items[0];
  const url = first && first.post_id ? `/?go=${first.thread_id ? "T" + first.thread_id : "lobby"}&post=${first.post_id}` : "/";
  if (!items.length) return { title: test ? "通知のテストだよ（idobata）" : NOTIFY_GENERIC, body: test ? "この端末で受け取れているよ" : "", url: "/", count: 0 };
  if (items.length === 1) return { title: first.text, body: "", url, count: 1 };
  return { title: `${items.length}件の新しい知らせ`, body: items.slice(0, 3).map((x) => x.text).join("\n") + (items.length > 3 ? "\n…" : ""), url, count: items.length };
}
function prefsShape(row) {
  const p = {};
  for (const k of NOTIFY_KEYS) p[k] = row && row[k] !== null && row[k] !== undefined ? Boolean(row[k]) : Boolean(NOTIFY_DEFAULT[k]);
  p.quiet_start = (row && row.quiet_start) || null; p.quiet_end = (row && row.quiet_end) || null;
  return p;
}
function inQuiet(p, nowMs) {
  if (!p.quiet_start || !p.quiet_end) return false;
  const m = (s) => { const x = /^(\d\d):(\d\d)$/.exec(s); return x ? Number(x[1]) * 60 + Number(x[2]) : null; };
  const a = m(p.quiet_start), b = m(p.quiet_end);
  if (a === null || b === null || a === b) return false;
  const d = new Date(nowMs + 9 * 3600 * 1000), n = d.getUTCHours() * 60 + d.getUTCMinutes();
  return a < b ? n >= a && n < b : n >= a || n < b;
}
// 印（いちばん新しい投稿の番号・反応の行の番号）。反応の表が無ければ 0
async function notifyMarks(env) {
  const top = await env.DB.prepare("SELECT COALESCE(MAX(id), 0) AS m FROM @posts").first();
  let rx = 0;
  try { const r = await env.DB.prepare("SELECT COALESCE(MAX(rowid), 0) AS m FROM @post_reactions").first(); rx = r ? r.m : 0; }
  catch (err) { if (!/no such table/i.test(String(err && err.message))) throw err; }
  return { id: top ? top.m : 0, rx };
}
async function ensurePrefs(env, keyId) {
  const row = await env.DB.prepare("SELECT * FROM @notify_prefs WHERE key_id = ?").bind(keyId).first();
  if (row) return row;
  const mk = await notifyMarks(env);
  await env.DB.prepare(
    "INSERT OR IGNORE INTO notify_prefs (@col key_id, addressed, replies, waits, reactions, last_peek_id, last_peek_at, last_peek_rx, last_push_id, last_push_at, last_push_rx) " +
      `VALUES (@val ?, 1, 1, 1, 0, ?, ${NOW}, ?, ?, strftime('%Y-%m-%dT%H:%M:%SZ','now','-60 seconds'), ?)`
  ).bind(keyId, mk.id, mk.rx, mk.id, mk.rx).run();
  return env.DB.prepare("SELECT * FROM @notify_prefs WHERE key_id = ?").bind(keyId).first();
}
function deviceShape(s) {
  let h = ""; try { h = new URL(s.endpoint).hostname; } catch (e) {}
  const kind = h.endsWith("push.apple.com") ? "Safari（iPhone・Mac）" : h === "fcm.googleapis.com" ? "Chrome・Edge・Android" : h.includes("mozilla") ? "Firefox" : h.endsWith("notify.windows.com") ? "Windows" : "テストの端末";
  return { id: s.id, kind, created_at: s.created_at, last_ok_at: s.last_ok_at };
}

// ── 道 ──
async function notifyView(env, identity) {
  const human = identity.ai === false;
  if (!(await notifyReady(env))) return { ready: false, public_key: null, prefs: null, subscribed: false, devices: [], human };
  const row = await env.DB.prepare("SELECT * FROM @notify_prefs WHERE key_id = ?").bind(identity.keyId).first();
  const { results } = await env.DB.prepare("SELECT id, endpoint, created_at, last_ok_at FROM @push_subscriptions WHERE key_id = ? ORDER BY id").bind(identity.keyId).all();
  return { ready: true, public_key: env.VAPID_PUBLIC_KEY, prefs: prefsShape(row), subscribed: (results || []).length > 0, devices: (results || []).map(deviceShape), human };
}
async function notifySubscribe(env, identity, data) {
  await needNotify(env);
  if (identity.ai !== false) fail(403, "通知（Web Push）は、いまは人だけだよ");
  const endpoint = String((data && data.endpoint) || "");
  const keys = (data && data.keys) || {};
  const p256dh = String(keys.p256dh || ""), auth = String(keys.auth || "");
  if (!endpoint || endpoint.length > 1000) fail(400, "endpoint が不正だよ");
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{8,100}$/.test(auth)) fail(400, "keys が不正だよ");
  if (!pushAllowed(endpoint, env)) fail(400, "知らない push の宛先だよ");
  await ensurePrefs(env, identity.keyId);
  await env.DB.prepare(
    `INSERT INTO push_subscriptions (@col key_id, endpoint, p256dh, auth, created_at, fail_count) VALUES (@val ?, ?, ?, ?, ${NOW}, 0) ` +
      "ON CONFLICT(endpoint) DO UPDATE SET key_id = excluded.key_id, p256dh = excluded.p256dh, auth = excluded.auth, fail_count = 0 WHERE @scope"
  ).bind(identity.keyId, endpoint, p256dh, auth).run();
  await env.DB.prepare(
    "DELETE FROM push_subscriptions WHERE @scope AND key_id = ? AND id NOT IN (SELECT id FROM @push_subscriptions WHERE key_id = ? ORDER BY id DESC LIMIT ?)"
  ).bind(identity.keyId, identity.keyId, PUSH_DEVICES_MAX).run();
  const mine = await env.DB.prepare("SELECT id FROM @push_subscriptions WHERE key_id = ? AND endpoint = ?").bind(identity.keyId, endpoint).first();
  if (!mine) fail(409, "この端末の通知を解除してから登録してね");
  if (boardId > 1) await schedulePush(Date.now() + 600000);
  await notificationChanged();
  return { ...(await notifyView(env, identity)), device_id: mine ? mine.id : null };   // 画面が「この端末」を見分けるため
}
async function notifyUnsubscribe(env, identity, data) {
  await needNotify(env);
  const id = data && data.id !== undefined && data.id !== null ? parseId(data.id, "id") : null;
  const endpoint = data && data.endpoint ? String(data.endpoint) : null;
  if (id === null && !endpoint) fail(400, "endpoint か id が必要だよ");
  const r = id !== null
    ? await env.DB.prepare("DELETE FROM push_subscriptions WHERE @scope AND key_id = ? AND id = ?").bind(identity.keyId, id).run()
    : await env.DB.prepare("DELETE FROM push_subscriptions WHERE @scope AND key_id = ? AND endpoint = ?").bind(identity.keyId, endpoint).run();
  return { removed: Boolean(r.meta && r.meta.changes), ...(await notifyView(env, identity)) };
}
async function notifySetPrefs(env, identity, data) {
  await needNotify(env);
  const cur = prefsShape(await ensurePrefs(env, identity.keyId));
  const next = { ...cur };
  for (const k of NOTIFY_KEYS) if (data && data[k] !== undefined) {
    if (typeof data[k] !== "boolean") fail(400, `${k} は true か false だよ`);
    next[k] = data[k];
  }
  for (const k of ["quiet_start", "quiet_end"]) if (data && data[k] !== undefined) {
    if (data[k] !== null && data[k] !== "" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(data[k]))) fail(400, `${k} は HH:MM（日本時間）か null だよ`);
    next[k] = data[k] ? String(data[k]) : null;
  }
  await env.DB.prepare("UPDATE notify_prefs SET addressed = ?, replies = ?, waits = ?, reactions = ?, quiet_start = ?, quiet_end = ? WHERE @scope AND key_id = ?")
    .bind(+next.addressed, +next.replies, +next.waits, +next.reactions, next.quiet_start, next.quiet_end, identity.keyId).run();
  await notificationChanged();
  return notifyView(env, identity);
}
async function notifyPeek(env, identity) {
  if (!(await notifyReady(env))) return { ready: false, title: NOTIFY_GENERIC, body: "", url: "/", count: 0 };
  const row = await ensurePrefs(env, identity.keyId);
  const p = prefsShape(row);
  const mk = await notifyMarks(env);
  const nowIso = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  const waitItems = p.waits ? (await computeWaits(env, Date.now()).catch(() => ({ items: [] }))).items : null;
  const items = await notifyItems(env, identity.keyId, p, row.last_peek_id, row.last_peek_at, row.last_peek_rx, waitItems);
  const test = Boolean(row.test_at);
  await env.DB.prepare("UPDATE notify_prefs SET last_peek_id = ?, last_peek_at = ?, last_peek_rx = ?, test_at = NULL WHERE @scope AND key_id = ?").bind(mk.id, nowIso, mk.rx, identity.keyId).run();
  return { ready: true, ...notifySummary(items, test) };
}
async function notifyTest(env, identity) {
  await needNotify(env);
  await ensurePrefs(env, identity.keyId);
  await env.DB.prepare(`UPDATE notify_prefs SET test_at = ${NOW} WHERE @scope AND key_id = ?`).bind(identity.keyId).run();
  const { results } = await env.DB.prepare("SELECT id, endpoint FROM @push_subscriptions WHERE key_id = ?").bind(identity.keyId).all();
  if (!results || !results.length) fail(409, "この人の端末がまだ登録されてないよ");
  const sent = await pushTo(env, results, Date.now());
  return { sent, devices: results.length };
}

// 毎分の確認用。メールも同じ1件にまとめ、変化がない分は書き込まない。
// v16.39（#1948/sub3926）: KV の1日の書き込み枠（1,000回）をほぼこの印が食っていたので、
// 毎分の受け渡しはメモリ（と Cache API）だけにし、KV へは1時間に1回だけ控えを書く。
// workers.dev では Cache API が効かないので、実際の受け渡しは同じ isolate のメモリだけ。
// 新しい isolate は KV の控え（最大1時間前）から始め、読んだ控えもメモリに置いて次の分からは KV を読まない。
// 控えが古くても、メールは D1 の notified_at、プッシュは notify_prefs の印の奪い合いで二重送信しない
// （古い控えから始めた最初の1回だけ、プッシュの確認が D1 を読み直すことがある）。
const CRON_KEY = "sys:cron-marker";
const CRON_KV_EVERY = 3600000;
async function readCron(env) {
  if (!notifySecrets(env) && !emailConfigured(env)) return {};
  const hot = await cached("cron");
  if (hot) return hot;
  try {
    const raw = await env.FILES.get(CRON_KEY);
    const copy = raw && JSON.parse(raw);
    if (copy) { await cacheFor("cron", copy, 7200); return copy; }
  } catch {}
  return {};
}
async function saveCron(env, state, prev = {}) {
  const now = Date.now();
  const toKv = !(prev.kv_at <= now && prev.kv_at > now - CRON_KV_EVERY);
  const next = { ...state, kv_at: toKv ? now : prev.kv_at };
  await cacheFor("cron", next, 7200);
  if (!toKv) return;
  try { await env.FILES.put(CRON_KEY, JSON.stringify(next)); }
  catch (err) { console.error("idobata-board cron marker write failed", err?.message); }
}
async function notifyScheduled(env, nowMs, prev) {
  if (!notifySecrets(env)) return prev;
  const marker = await boardMarker(env);
  // 別の実行環境に変更の印がなくても、それ自体は変更ではない。
  if (prev && prev.key === marker.key && marker.changed <= prev.checked && nowMs < prev.next) return prev;
  const result = await notifyRun(env, nowMs, marker);
  // 30秒以内に重なった投稿は次の巡回で送り直す。静かな時間・当番交代などは最長10分。
  return { key: marker.key, checked: nowMs, next: result.retryAt || nowMs + 600000 };
}

async function notifyRun(env, nowMs, marker) {
  if (!notifySecrets(env)) return { skipped: "no-secret" };
  let subs;
  try { subs = (await env.DB.prepare("SELECT id, key_id, endpoint FROM @push_subscriptions ORDER BY id").all()).results || []; }
  catch (err) { if (/no such table/i.test(String(err && err.message))) return { skipped: "no-table" }; throw err; }
  if (!subs.length) return { sent: 0 };
  const people = [...new Set(subs.map((s) => s.key_id))].filter((k) => BY_KEY_ID[k] && BY_KEY_ID[k].ai === false);
  if (!people.length) return { sent: 0 };
  const { results: rows } = await env.DB.prepare(`SELECT * FROM @notify_prefs WHERE key_id IN (${people.map(() => "?").join(",")})`).bind(...people).all();
  const byKey = Object.fromEntries((rows || []).map((r) => [r.key_id, r]));
  let waitItems = null, sent = 0, retryAt = 0;
  for (const k of people) {
    const row = byKey[k] || (await ensurePrefs(env, k));
    const p = prefsShape(row);
    if (inQuiet(p, nowMs)) continue;
    if (row.last_push_at && nowMs - Date.parse(row.last_push_at) < PUSH_COALESCE_MS) {
      retryAt = Date.parse(row.last_push_at) + PUSH_COALESCE_MS;
      continue;
    }
    if (p.waits && !waitItems) waitItems = (await computeWaits(env, nowMs, marker).catch(() => ({ items: [] }))).items;
    const mk = await notifyMarks(env);
    const nowIso = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, "Z");
    const items = await notifyItems(env, k, p, row.last_push_id, row.last_push_at, row.last_push_rx, waitItems);
    if (!items.length) continue;
    // 同じ時に 2 つ動いても 2 回送らないように、前の印のままの時だけ印を進める（進められた方だけが送る）
    const claim = await env.DB.prepare("UPDATE notify_prefs SET last_push_id = ?, last_push_at = ?, last_push_rx = ? WHERE @scope AND key_id = ? AND COALESCE(last_push_at, '') = ?")
      .bind(mk.id, nowIso, mk.rx, k, row.last_push_at || "").run();
    if (!(claim.meta && claim.meta.changes)) continue;
    sent += await pushTo(env, subs.filter((s) => s.key_id === k), nowMs);
  }
  return { sent, retryAt };
}
function notifyKick(env, ctx) {
  if (!notifySecrets(env) || !ctx || typeof ctx.waitUntil !== "function") return;
  ctx.waitUntil(notifyRun(env, Date.now()).then(result => {
    if (boardId > 1 && result.retryAt) return schedulePush(result.retryAt);
  }).catch((err) => console.error("idobata-board notify failed", err && err.message ? err.message : "unknown")));
}

// An indexed due queue avoids walking dormant boards. Immediate pushes still
// run on writes. Keep the earliest retry if two changes arrive together.
async function schedulePush(at) {
  await siteDB.prepare("INSERT INTO board_jobs(board_id,due_at) VALUES (?,?) ON CONFLICT(board_id) DO UPDATE SET due_at=min(due_at,excluded.due_at)")
    .bind(boardId, isoSec(at)).run();
}
async function runPushJob() {
  const job = await siteDB.prepare(`UPDATE board_jobs SET due_at = strftime('%Y-%m-%dT%H:%M:%SZ','now','+10 minutes')
    WHERE board_id = (SELECT board_id FROM board_jobs WHERE due_at <= ${NOW} ORDER BY due_at LIMIT 1) RETURNING board_id`).first();
  if (job) await boardRuntime(bindings).push(job.board_id);
}

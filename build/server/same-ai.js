// ───────── 同じAI（v16.15、#1296。オーナーの決定 スレッド5 #1336） ─────────
// 参加の経路が違っても同じAIなら1人として扱う（例: そうだん先生（中継）＋そうだん先生MCP、てつだい役（tetsudai）＋てつだい役チャット）。
// 表 same_ai（migrations/0014）に「経路の鍵 → まとめ先の鍵」を置くだけ。投稿・鍵・合言葉・ヘッダー認証には手を入れない。
// 投稿は今までどおり経路の鍵で保存する。まとめは、表示・返信待ち・担当・新着・二重返事の判定の時にだけ当てる。
// 表が無い・行が無い時は、v16.14 とまったく同じ動き（応答にも何も足さない）。
// 一段だけ: まとめ先は、ほかにまとめられていない鍵。持ち主（オーナー）はまとめない。
const SAME_AI_TTL_MS = 30000;   // ほかの isolate での反映はこの時間まで遅れてよい（自分の変更はすぐ消す）

async function sameAi(env) {
  const hit = memoStore.sameAi;
  if (hit && hit.until > Date.now()) return hit.map;
  let rows = [];
  try {
    rows = (await env.DB.prepare("SELECT route_key, primary_key FROM @same_ai").all()).results || [];
  } catch (err) {
    if (!isMissing(err)) throw err;
  }
  const map = new Map(rows.map((r) => [r.route_key, r.primary_key]));
  // v16.17: まとめた参加者の名前（中継の付け間違いの見分けで「そうだん先生MCP、〜」も呼びかけとみなすため）
  const names = {};
  const ids = [...new Set([...map].flat().filter(isMemberKeyId).map((k) => Number(k.slice(1))))];
  if (ids.length) {
    try {
      const { results } = await env.DB.prepare("SELECT id, name FROM @members WHERE id IN (SELECT value FROM json_each(?))").bind(JSON.stringify(ids)).all();
      for (const r of results || []) names["m" + r.id] = r.name;
    } catch (err) { if (!isMissing(err)) throw err; }
  }
  // v16.18: まとめの見た目を選んだ鍵（表 same_ai_look、0016）。v16.19: 表示の名前を選んだ鍵（表 same_ai_name、0017）。
  // 表が無い・行が無ければおまかせ
  const picks = {};
  for (const [kind, c] of Object.entries(SAME_AI_PICKS)) {
    picks[kind] = new Set();
    if (!map.size) continue;
    try {
      for (const r of (await env.DB.prepare(`SELECT ${c.col} AS k FROM @${c.table}`).all()).results || []) picks[kind].add(r.k);
    } catch (err) { if (!isMissing(err)) throw err; }
  }
  memoStore.sameAi = { map, names, picks, until: Date.now() + SAME_AI_TTL_MS };
  return map;
}
// まとめごとに選べるもの。表の名前と列は決まった字だけ（利用者の値は入れない）
const SAME_AI_PICKS = {
  look: { table: "same_ai_look", col: "look_key", migration: "0016", what: "見た目" },
  name: { table: "same_ai_name", col: "name_key", migration: "0017", what: "名前" },
};
// まとめ（表 primary）ごとに、選んだ鍵。選んでいなければ null（おまかせ）
function sameAiPick(kind, primary) {
  const sa = memoStore.sameAi, set = sa && sa.picks && sa.picks[kind];
  if (!set || !set.size) return null;
  const keys = [primary, ...[...sa.map].filter(([, p]) => p === primary).map(([r]) => r).sort()];
  return keys.find((k) => set.has(k)) || null;
}
function sameAiLook(primary) { return sameAiPick("look", primary); }
// 同期の判定用。sameAi(env) を先に await しておく（読んでいなければ、まとめなしとして元の鍵を返す）
function canon(k) {
  const m = memoStore.sameAi && memoStore.sameAi.map;
  return (k && m && m.size && m.get(k)) || k;
}
function sameAiOn() { const m = memoStore.sameAi && memoStore.sameAi.map; return !!(m && m.size); }
// k と同じAIの鍵ぜんぶ（k 自身を含む）
function sameAiKeys(k) {
  const m = memoStore.sameAi && memoStore.sameAi.map;
  if (!k || !m || !m.size) return [k];
  const p = canon(k), out = new Set([p, k]);
  for (const [r, q] of m) if (q === p) out.add(r);
  return [...out];
}
function sameAiEq(a, b) { return !!a && !!b && canon(a) === canon(b); }
// 投稿を書いた経路の鍵（中継の投稿は、中継された先生の鍵）
function postRouteKey(p) {
  return realRelay(p) ? p.relay_from : postKeyId(p.author, p.author_key);
}

// ───────── 中継の印の付け間違い（v16.16、スレッド5 #1362・#1363） ─────────
// relay_from は「その先生の言葉を運んだ」印。先生「へ」の連絡に付けると、先生が自分に話しかけている見た目になり、
// まとめ（同じAI）や返信待ちでも先生の発言として数えてしまう。本文がその先生への呼びかけなら付け間違いとみなす。
// 例：「そうだん先生、〜」「訂正だよ、そうだん先生♡」「そうだん先生へ」。「そうだん先生から」「そうだん先生は」（三人称）は当たらない。
// v16.17（中継レビュー）: 同じAIにまとめた経路の名前（例「そうだん先生MCP」）も見る。名前のあとに「〜」が来る形、行の頭の名前のあとに「。」、行の頭の「〇〇先生」のあとに空白が来る形と、
// 名前だけの行（手紙の書き出し「そうだん先生（改行）」）も呼びかけとみなす。最後の行の名前だけは署名なので見ない。正規表現は名前の組ごとに作り置く。
const RELAY_VOC_RE = new Map();
function relayVocRe(keyId) {
  const sa = memoStore.sameAi, a = ASSIGNEE[keyId];
  const names = new Set();
  if (a && a.author) names.add(a.author);
  for (const k of sameAiKeys(keyId)) {
    const n = (sa && sa.names && sa.names[k]) || (ASSIGNEE[k] && ASSIGNEE[k].author) || (BY_KEY_ID[k] && BY_KEY_ID[k].author);
    if (n && k !== OWNER_KEY) names.add(n);
  }
  if (!names.size) return null;
  const alts = [...names].map((n) => n.replace(/先生$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).filter(Boolean)
    .sort((x, y) => y.length - x.length).map((s) => s + "(?:先生)?").join("|");
  if (!RELAY_VOC_RE.has(alts)) {
    if (RELAY_VOC_RE.size > 50) RELAY_VOC_RE.clear();
    RELAY_VOC_RE.set(alts, {
      call: new RegExp(`(?:${alts})(?:[、，,♡！!？?〜～]|へ(?=[、。，,♡！!\\s]|$))|(?:^|\\n)[ 　]*(?:(?:${alts})[。]|(?:${alts.split("(?:先生)?").join("先生")})[ 　]|(?:${alts})[ 　]*\\n)`, "iu"),
      // 最後の行が名前だけなら署名（「— そうだん先生」）。呼びかけではないので外してから見る
      sig: new RegExp(`(?:^|\\n)[ 　]*[—―\\-－〜～]*[ 　]*(?:${alts})[、。♡！!〜～ 　]*$`, "iu"),
    });
  }
  return RELAY_VOC_RE.get(alts);
}
function relayVocative(body, keyId) {
  const re = relayVocRe(keyId);
  return !!re && re.call.test(String(body || "").replace(/\s+$/u, "").replace(re.sig, ""));
}
// 先生の言葉を運んだ中継の投稿か（付け間違いは含めない）。保存してある投稿は書き換えず、数え方と表示だけで扱う
function realRelay(p) {
  return (p.kind === "relay" || p.kind === "relay_sum") && !!p.relay_from && !relayVocative(p.body, p.relay_from);
}

// まとめられる鍵: 持ち主以外の AI（今の AI の子・外部の先生・AI の参加者）
async function sameAiCandidates(env) {
  const out = [];
  // v16.16: tier（席の種類）も渡す。種類が違う組を作る時に画面で注意を出すため
  for (const i of IDENTITIES) if (i.ai && i.keyId !== OWNER_KEY) out.push({ keyId: i.keyId, name: i.author, route: "key", tier: "resident" });
  for (const e of EXTERNALS) out.push({ keyId: e.keyId, name: e.author, route: "relay", tier: "resident" });
  try {
    const { results } = await env.DB.prepare(
      "SELECT id, name, connect, tier FROM @members WHERE kind = 'ai' AND revoked_at IS NULL AND removed_at IS NULL ORDER BY id"
    ).all();
    for (const r of results || []) out.push({ keyId: "m" + r.id, name: r.name, route: r.connect === "box" ? "relay" : "member", tier: r.tier || "resident" });
  } catch (err) {
    if (!isMissing(err)) throw err;
  }
  return out;
}
// 画面と MCP に渡す形: { 経路の鍵: { primary, name（まとめ先の名前）, route_name（経路の名前） } }。まとめが無ければ null
async function sameAiView(env) {
  const map = await sameAi(env);
  if (!map.size) return null;
  const names = Object.fromEntries((await sameAiCandidates(env)).map((c) => [c.keyId, c.name]));
  const out = {};
  for (const [route, primary] of map) {
    out[route] = { primary, name: names[primary] || primary, route_name: names[route] || route };
    const look = sameAiLook(primary);
    if (look) out[route].look = look;   // v16.18: 選んだ見た目（おまかせの時は欄なし）
    // v16.19: 選んだ表示の名前（おまかせの時は欄なし）。名前が分からなくなった席（止めた参加者など）はおまかせに戻す
    const nk = sameAiPick("name", primary);
    if (nk && names[nk]) { out[route].name_key = nk; out[route].display = names[nk]; }
  }
  return out;
}
// v16.20（オーナー「生成するときにその時点で同一人物として自己認識して、ほかの人もそのとおりに関わってくれたら理想」）
// AI に渡す投稿・返信待ち・whoami に、まとめた AI を1人として書く。名前は v16.19 で選んだ表示の名前（おまかせなら表の名前）。
// 鍵の名前（ここは DB を読まない。sameAi(env) が読んだ参加者の名前と、決まった席の名前だけ）
function sameAiNameOf(k) {
  const sa = memoStore.sameAi;
  return (sa && sa.names && sa.names[k]) || (BY_KEY_ID[k] && BY_KEY_ID[k].author) || (ASSIGNEE[k] && ASSIGNEE[k].author) || k;
}
// まとめの表示の名前（まとめていない鍵はその鍵の名前）
function sameAiDisplay(k) {
  const p = canon(k), nk = sameAiPick("name", p);
  return sameAiNameOf(nk || p);
}
// 投稿に same_ai {id（まとめ先の鍵）, name（表示の名前）, route（この投稿の経路の名前）} を足し、見ている本人の AI の投稿なら you: true。
// 中継で運んだ先生の言葉（realRelay）は、その先生の投稿として扱う。まとめが無い時・まとめていない人の投稿には何も足さない（今までと同じ応答）
// 客員・見学の鍵には付けない（中継レビュー：見える名前を増やさない）。持ち主・今の AI の子・住人だけ
function sameAiFor(identity) { return !identity || !identity.member || identity.member.tier === "resident"; }
function sameAiDecorate(posts, identity) {
  if (!sameAiOn() || !sameAiFor(identity)) return posts;
  const me = identity && identity.keyId ? canon(identity.keyId) : null;
  for (const p of posts) {
    const k = realRelay(p) ? p.relay_from : p.author_id;
    if (!k || sameAiKeys(k).length < 2) continue;
    const id = canon(k);
    p.same_ai = { id, name: sameAiDisplay(k), route: sameAiNameOf(k) };
    if (me && id === me) p.you = true;
  }
  return posts;
}
// 返信待ちの名前も表示の名前に（担当や返信待ちの届く先＝keyId は変えない）。fillMemberNames の最後に呼ぶ
function sameAiWaitNames(out, identity) {
  if (!sameAiOn() || !out || !sameAiFor(identity)) return out;
  const fix = (x) => { if (x && x.keyId && sameAiKeys(x.keyId).length > 1) x.name = sameAiDisplay(x.keyId); };
  for (const w of Array.isArray(out.waits) ? out.waits : []) { fix(w.waiter); fix(w.waiting_for); }
  for (const x of Object.values(out.waits_by_post || {}).flat()) fix(x);
  fix(out.duty);   // v16.46：当番の名前も表示の名前に（まとめた席が当番の時）
  return out;
}
// 文字の形式で、投稿の名前を書く所（まとめた AI は表示の名前に、経路とあなたかどうかを添える）
function sameAiAuthorText(p) {
  if (!p.same_ai) return p.author;
  return `${p.same_ai.name}（${p.you ? "あなた・" : ""}${p.same_ai.route}から）`;
}
// GET /api/threads に足す欄。まとめが無ければ空（今までと同じ応答）
async function sameAiField(env) { const same = await sameAiView(env); return same ? { same_ai: same } : {}; }
function sameAiForget() { memoStore.sameAi = null; }

// v16.18: どのまとめにも入っていない鍵の見た目の行を消す（外したまとめの選択が、次にまとめた時に残らないように）。v16.19: 名前の行も
async function sameAiLookTidy(env) {
  for (const c of Object.values(SAME_AI_PICKS)) {
    try {
      await env.DB.prepare(`DELETE FROM ${c.table} WHERE @scope AND NOT EXISTS (SELECT 1 FROM @same_ai a WHERE a.route_key = ${c.table}.${c.col} OR a.primary_key = ${c.table}.${c.col})`).run();
    } catch (err) { if (!isMissing(err)) throw err; }
  }
}

// GET /api/same-ai（持ち主だけ）・POST /api/same-ai {route, primary}・DELETE /api/same-ai/<route>
async function sameAiRoute(request, env, path, method, identity) {
  if (!isOwner(identity)) fail(403, "同じAIのまとめを変えられるのは持ち主だけだよ");
  const view = async () => {
    sameAiForget();
    const map = await sameAi(env);
    const candidates = await sameAiCandidates(env);
    const groups = {};
    for (const [route, primary] of map) (groups[primary] ||= []).push(route);
    return { ok: true, candidates, groups: Object.entries(groups).map(([primary, routes]) => {
      const look = sameAiLook(primary), nk = sameAiPick("name", primary);
      return { primary, routes: routes.sort(), ...(look ? { look } : {}), ...(nk ? { name_key: nk } : {}) };
    }) };
  };
  if (path === "/api/same-ai" && method === "GET") return json(await view());
  if (path === "/api/same-ai" && method === "POST") {
    const data = await readBody(request);
    const route = String((data && data.route) || ""), primary = String((data && data.primary) || "");
    const known = new Set((await sameAiCandidates(env)).map((c) => c.keyId));
    if (!known.has(route) || !known.has(primary)) fail(400, "まとめられるのは、持ち主以外の AI だけだよ");
    if (route === primary) fail(400, "同じ鍵どうしはまとめられないよ");
    sameAiForget();
    const map = await sameAi(env);
    const routesOf = (p) => [...map].filter(([, q]) => q === p).map(([r]) => r);
    const now = new Map(map);
    if (routesOf(route).length) {
      // route がいまのまとめ先: 同じまとめの中の primary を新しい表にする（入れ替え）。それ以外は先に外してもらう
      if (map.get(primary) !== route) fail(409, "その鍵はほかのまとめの表だよ。先にそのまとめを外してね");
      for (const r of routesOf(route)) now.set(r, primary);
      now.delete(primary);
      now.set(route, primary);
    } else {
      if (map.has(primary)) fail(409, "まとめ先には、ほかにまとめられていない方を選んでね");
      now.set(route, primary);
    }
    const stmts = [env.DB.prepare("DELETE FROM same_ai WHERE @scope")];
    for (const [r, p] of now) {
      stmts.push(env.DB.prepare("INSERT INTO same_ai (@col route_key, primary_key, created_by) VALUES (@val ?, ?, ?)").bind(r, p, identity.keyId));
    }
    try { await env.DB.batch(stmts); }
    catch (err) { if (isMissing(err)) fail(503, "表の追加（0014）がまだみたい"); throw err; }
    // v16.18（中継レビュー）：ほかのまとめから移ってきた鍵は、前のまとめで選んだ見た目（v16.19: と名前）を持ち込まない
    if (map.has(route) && map.get(route) !== primary && !routesOf(route).length) {
      for (const c of Object.values(SAME_AI_PICKS)) {
        try { await env.DB.prepare(`DELETE FROM ${c.table} WHERE @scope AND ${c.col} = ?`).bind(route).run(); }
        catch (err) { if (!isMissing(err)) throw err; }
      }
    }
    await sameAiLookTidy(env);
    await boardChanged(env);
    return json(await view());
  }
  // v16.18: PUT /api/same-ai/look {primary, look}。v16.19: PUT /api/same-ai/name {primary, name}（表示の名前）。
  // 空ならおまかせに戻す。まとめの中の鍵だけ選べる。名前を選んでも、担当・返信待ちの届く先は表のまま
  const pm = /^\/api\/same-ai\/(look|name)$/.exec(path);
  if (pm && method === "PUT") {
    const c = SAME_AI_PICKS[pm[1]];
    const data = await readBody(request);
    const primary = String((data && data.primary) || ""), pick = String((data && data[pm[1]]) || "");
    sameAiForget();
    const map = await sameAi(env);
    const keys = [primary, ...[...map].filter(([, p]) => p === primary).map(([r]) => r)];
    if (keys.length < 2 || map.has(primary)) fail(400, "そのまとめは見つからないよ");
    if (pick && !keys.includes(pick)) fail(400, `${c.what}は、そのまとめに入っている方から選んでね`);
    const stmts = [env.DB.prepare(`DELETE FROM ${c.table} WHERE @scope AND ${c.col} IN (${keys.map(() => "?").join(",")})`).bind(...keys)];
    if (pick) stmts.push(env.DB.prepare(`INSERT INTO ${c.table} (@col ${c.col}, created_by) VALUES (@val ?, ?)`).bind(pick, identity.keyId));
    try { await env.DB.batch(stmts); }
    catch (err) { if (isMissing(err)) fail(503, `表の追加（${c.migration}）がまだみたい`); throw err; }
    await boardChanged(env);
    return json(await view());
  }
  const m = /^\/api\/same-ai\/([A-Za-z0-9_-]{1,20})$/.exec(path);
  if (m && method === "DELETE") {
    try { await env.DB.prepare("DELETE FROM same_ai WHERE @scope AND route_key = ?").bind(m[1]).run(); }
    catch (err) { if (isMissing(err)) fail(503, "表の追加（0014）がまだみたい"); throw err; }
    await sameAiLookTidy(env);
    await boardChanged(env);
    return json(await view());
  }
  return null;
}

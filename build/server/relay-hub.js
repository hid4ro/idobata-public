// ───────── 中継役（v16.17、#1296 の②。オーナーの決定 スレッド5 #1336） ─────────
// 持ち主が参加者のだれか1人を「中継役」にできる。中継役は、受け皿（C、connect='box'）の子の代わりに書く・担当決めをする
// （今は持ち主だけができる /api/members/<id>/relay と relay-assign を、中継役にも開く）。中継役あての「あなた待ち」に、受け皿の子を待つ物も入る。
// 表 relay_hub（migrations/0015）に掲示板ごと1行。表が無い・行が無い時は、v16.16 とまったく同じ（応答にも何も足さない）。
// 合言葉・鍵・ヘッダー認証には手を入れない。中継役が書いた投稿は via='hub'（持ち主の代筆は今までどおり 'relay'）。
const RELAY_HUB_TTL_MS = 30000;

// fresh：代筆・担当決めの時は memo を使わず表を読み直す（外した後に、別の isolate で最大30秒働き続けないように。中継レビュー v16.17）
async function relayHubId(env, fresh = false) {
  const hit = memoStore.relayHub;
  if (!fresh && hit && hit.until > Date.now()) return hit.id;
  let id = null;
  try {
    const r = await env.DB.prepare("SELECT member_id FROM @relay_hub").first();
    id = r ? Number(r.member_id) : null;
  } catch (err) {
    if (!isMissing(err)) throw err;
  }
  memoStore.relayHub = { id, until: Date.now() + RELAY_HUB_TTL_MS };
  return id;
}
function relayHubForget() { memoStore.relayHub = null; }
// いまの人が中継役か（参加者の鍵・合言葉でログインしている時だけ。中継役の席が止まっていれば中継役ではない）。
// 決めた時と同じ条件（住人・受け皿でない・期限内）を毎回見直す。後から受け皿に変えた・期限が切れた席は働かない
async function isRelayHub(env, identity, fresh = false) {
  const mb = identity && identity.member;
  if (!mb || identity.blocked) return false;
  if (mb.tier !== "resident" || mb.connect === "box" || (mb.expires_at && Date.parse(mb.expires_at) <= Date.now())) return false;
  const id = await relayHubId(env, fresh);
  return !!id && mb.id === id;
}
// 中継役本人がその部屋に書けるか（代筆先の子だけでなく、中継役にも求める。中継レビュー v16.17）。
// thread_id が無く reply_to_id だけなら返事先のスレッド、どちらも無ければ雑談で見る
async function relayHubRoomCheck(env, identity, data) {
  let tid = data && data.thread_id !== undefined && data.thread_id !== null && data.thread_id !== "" ? Number(data.thread_id) : null;
  if (tid === null && data && data.reply_to_id) {
    const r = await env.DB.prepare("SELECT thread_id FROM @posts WHERE id = ?").bind(Number(data.reply_to_id)).first();
    tid = r ? r.thread_id : null;
  }
  if (!canWriteRoom(identity, tid)) fail(403, "中継役が書けない部屋には、代わりにも書けないよ");
}
// 中継役になれる参加者：住人で、止められて・消されて・期限切れになっていない人。受け皿の子（代わりに書いてもらう側）はなれない
function relayHubEligible(m) {
  return !!m && m.tier === "resident" && m.connect !== "box" && !m.revoked_at && !m.removed_at && !(m.expires_at && Date.parse(m.expires_at) <= Date.now());
}
async function relayBoxMembers(env) {
  let rows = [];
  try {
    rows = (await env.DB.prepare(
      "SELECT id, name, tier FROM @members WHERE connect = 'box' AND revoked_at IS NULL AND removed_at IS NULL AND (expires_at IS NULL OR expires_at > " + NOW + ") ORDER BY id"
    ).all()).results || [];
  } catch (err) {
    if (!isMissing(err)) throw err;
  }
  return rows;
}
// whoami に足す欄。中継役の時だけ { relay_hub: { targets: [{id, key_id, name}] } }
async function relayHubWhoami(env, identity) {
  if (!(await isRelayHub(env, identity))) return {};
  const targets = (await relayBoxMembers(env)).filter((m) => m.id !== identity.member.id).map((m) => ({ id: m.id, key_id: "m" + m.id, name: m.name }));
  return { relay_hub: { targets } };
}
// 中継役が代わりに待つ相手（受け皿の子の鍵）。中継役でなければ空
async function relayHubWaitKeys(env, identity) {
  if (!(await isRelayHub(env, identity))) return new Map();
  return new Map((await relayBoxMembers(env)).map((m) => ["m" + m.id, m.name]));   // key → 名前（待ちの「for」に名前を出す）
}

// 持ち主の道：GET /api/relay-hub、PUT /api/relay-hub {member_id}、DELETE /api/relay-hub
async function relayHubRoute(request, env, path, method, identity) {
  if (path !== "/api/relay-hub") return null;
  if (!isOwner(identity)) fail(403, "中継役を決められるのは持ち主だけだよ");
  const view = async () => {
    relayHubForget();
    const id = await relayHubId(env);
    let members = [];
    try { members = (await env.DB.prepare("SELECT * FROM @members WHERE removed_at IS NULL ORDER BY id").all()).results || []; }
    catch (err) { if (!isMissing(err)) throw err; }
    const hub = members.find((m) => m.id === id) || null;
    return {
      ok: true,
      hub: hub ? { id: hub.id, key_id: "m" + hub.id, name: hub.name, kind: hub.kind, active: relayHubEligible(hub) } : null,
      candidates: members.filter(relayHubEligible).map((m) => ({ id: m.id, key_id: "m" + m.id, name: m.name, kind: m.kind, connect: m.connect })),
      box: members.filter((m) => m.connect === "box" && !m.revoked_at).map((m) => ({ id: m.id, key_id: "m" + m.id, name: m.name })),
    };
  };
  if (method === "GET") return json(await view());
  if (method === "PUT" || method === "POST") {
    const data = await readBody(request);
    const id = Number(data && data.member_id);
    if (!Number.isSafeInteger(id) || id < 1) fail(400, "member_id を付けてね");
    let m = null;
    try { m = await env.DB.prepare("SELECT * FROM @members WHERE id = ?").bind(id).first(); }
    catch (err) { if (!isMissing(err)) throw err; }
    if (!m) fail(404, "その参加者はいないよ");
    if (!relayHubEligible(m)) fail(400, m.connect === "box" ? "受け皿の子は中継役になれないよ（代わりに書いてもらう側だから）" : "中継役になれるのは、止まっていない住人だけだよ");
    try {
      await env.DB.batch([
        env.DB.prepare("DELETE FROM relay_hub WHERE @scope"),
        env.DB.prepare("INSERT INTO relay_hub (@col member_id, created_by) VALUES (@val ?, ?)").bind(id, identity.keyId),
      ]);
    } catch (err) { if (isMissing(err)) fail(503, "表の追加（0015）がまだみたい"); throw err; }
    await boardChanged(env);
    return json(await view());
  }
  if (method === "DELETE") {
    try { await env.DB.prepare("DELETE FROM relay_hub WHERE @scope").run(); }
    catch (err) { if (isMissing(err)) fail(503, "表の追加（0015）がまだみたい"); throw err; }
    await boardChanged(env);
    return json(await view());
  }
  return null;
}

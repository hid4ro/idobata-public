// ───────── threads ─────────

const THREAD_SELECT =
  "SELECT t.*, " +
  "(SELECT MAX(id) FROM @posts p WHERE p.thread_id = t.id) AS last_post_id, " +
  "(SELECT MAX(created_at) FROM @posts p WHERE p.thread_id = t.id) AS last_post_at, " +
  "(SELECT COUNT(*) FROM @posts p WHERE p.thread_id = t.id AND p.kind IS NOT 'assign' AND p.kind IS NOT 'status' AND p.kind IS NOT 'settle') AS post_count " +
  "FROM @threads t";

function minutesSince(iso) {
  if (!iso) return Infinity;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Infinity : (Date.now() - t) / 60000;
}

function shapeThread(t) {
  const a = t.assignee ? ASSIGNEE[t.assignee] || memberAssigneeStub(t.assignee) : null;   // v14: a member can be the assignee
  const p = t.proposed_to ? ASSIGNEE[t.proposed_to] || memberAssigneeStub(t.proposed_to) : null;
  // いま誰が動く番か。ベル係はこの人を起こす（外部の先生ならつなぎ役）。
  let waitingOn = null;
  if (t.status === "asking") waitingOn = OWNER_KEY;
  else if (t.status !== "done") {
    if (p) waitingOn = p.external ? RELAY_HUB : p.keyId;
    else if (a) waitingOn = a.external ? RELAY_HUB : a.keyId;
    else waitingOn = RELAY_HUB;
  }
  // つなぎ役が拾う目安
  let stale = null;
  const lastMove = [t.last_post_at, t.updated_at].filter(Boolean).sort().pop();
  if (t.status === "new" && !t.proposed_to && minutesSince(t.created_at) > STALE_NEW_MIN) stale = "受付のまま提案が無い";
  else if (t.proposed_to && minutesSince(t.proposed_at) > STALE_PROPOSAL_MIN) stale = "担当の提案に返事が無い";
  else if (["doing", "checking", "planning"].includes(t.status) && minutesSince(lastMove) > STALE_WORK_HOURS * 60) stale = "24時間動きが無い";
  else if (t.status === "asking" && minutesSince(t.updated_at) > STALE_ASK_HOURS * 60) stale = boardText("オーナーの返事待ちが24時間");
  return {
    id: t.id, title: t.title, status: t.status, status_label: STATUS[t.status] || t.status,
    resume_status: t.resume_status, assignee: t.assignee, assignee_external: !!(a && a.external),
    relay_status: t.relay_status, board_ref: t.board_ref,
    proposed_to: t.proposed_to, proposed_by: t.proposed_by, proposed_at: t.proposed_at,
    declined: splitAddressed(t.declined), ai_ops: t.ai_ops,
    created_by: t.created_by, created_at: t.created_at, updated_at: t.updated_at, updated_by: t.updated_by,
    assigned_at: t.assigned_at, last_post_id: t.last_post_id, last_post_at: t.last_post_at, post_count: t.post_count,
    waiting_on: waitingOn, stale,
  };
}

async function listThreads(env, identity) {
  // v16.27: 数と最後の投稿の時刻は MCP の一覧と同じメモ（mcpThreadRows）から。前は THREAD_SELECT の相関サブクエリが、
  // 呼ばれるたびにスレッドごとの全投稿を読んでいて（投稿数の3〜4倍の行）、D1 の無料枠の1日の読み取りを使い切った。
  // 並びは前と同じ：終わったスレッドを後ろ、最後の動き（最後の投稿、無ければ更新）の新しい順、同じなら id の大きい順。最大200。
  const rows = await mcpThreadRows(env, identity, null, true);
  const moved = (t) => t.last_post_at || t.updated_at || "";
  rows.sort((a, b) => (a.status === "done") - (b.status === "done") || (moved(a) < moved(b) ? 1 : moved(a) > moved(b) ? -1 : 0) || b.id - a.id);
  const lobby = !identity || canSeeRoom(identity, null) ? await env.DB.prepare("SELECT MAX(id) AS id FROM @posts WHERE thread_id IS NULL").first() : null;
  return { threads: rows.slice(0, 200).map(shapeThread), lobby_last_id: lobby ? lobby.id || 0 : null };
}

async function loadThread(env, id) {
  const t = await env.DB.prepare(THREAD_SELECT + " WHERE t.id = ?").bind(id).first();
  if (!t) fail(404, "そのスレッドはないよ");
  return t;
}
async function getThread(env, id) { return shapeThread(await loadThread(env, id)); }

function cleanText(v, max, label) {
  if (v === undefined || v === null) return null;
  const s = String(v).trim();
  if (s.length > max) fail(400, `${label} は ${max} 文字までだよ`);
  return s || null;
}

// v16.33: 同じ掲示板に同じ題名のスレッドがあれば、後から来た方に「（2）」「（3）」…を付けて見分けられるようにする
// （画面の番号 T◯ を v16.32 で消したため）。作る時と題名を変える時だけ、この掲示板の題名を読む（スレッドの数の行）。
async function uniqueTitle(env, title, exceptId) {
  const { results } = await env.DB.prepare("SELECT title FROM @threads WHERE id != ?").bind(exceptId || 0).all();
  const used = new Set((results || []).map((r) => r.title));
  if (!used.has(title)) return title;
  for (let n = 2; ; n++) {
    const t = titleWithTail(title, "（" + n + "）");
    if (!used.has(t)) return t;
  }
}
// 「（2）」などを足した題名。長さは cleanText と同じ数え方で 80 まで（足りなければ元の題名の後ろを削る）
function titleWithTail(title, tail) {
  const cps = [...title];
  while (cps.join("").length + tail.length > MAX_TITLE) cps.pop();
  return cps.join("") + tail;
}

async function createThread(env, identity, data, ctx, opts) {   // v16.48：opts.reuseRecent は MCP の道だけが渡す（data からは読まない）
  const title = cleanText(data.title, MAX_TITLE, "題名");
  if (!title) fail(400, "題名が必要だよ");
  const boardRef = cleanText(data.board_ref, MAX_REF, "案件番号");
  const assignee = data.assignee ? String(data.assignee) : null;
  if (isMemberKeyId(assignee)) {
    const who = await memberById(env, Number(assignee.slice(1)), "assign");
    if (!who || who.blocked || who.member.tier !== "resident") fail(400, "新しいスレッドの担当は住人から選んでね");
  } else if (assignee && !Object.hasOwn(ASSIGNEE, assignee)) fail(400, "担当にできない人だよ");

  const body = cleanText(data.body, MAX_BODY, "本文");   // スレッドを作る前に確かめる（後で失敗すると題名だけ残る）
  // v16.48（#3001・#3003）：最初の投稿に宛先を付けられる（付けると、その人の返事待ちが立つ）。確かめは createPost と同じ。作る前に済ませる
  const addressed = normalizeAddressed(data.addressed_to);
  if (addressed === null) fail(400, `addressed_to は ${[...AUTHORS, ...EXTERNALS.map((e) => e.author)].join(" / ")} のいずれかだよ`);
  if (addressed.length && !body) fail(400, "宛先を付ける時は、最初の投稿（本文）も書いてね");
  await checkMemberAddressed(env, addressed);
  // v16.48（みまわり役 #2926、中継レビュー v16.47）：MCP の呼び直しで同じスレッドが2本立たないように。
  // 同じ人が同じ題名（「（2）」などが付いた物も）で1分以内に作ったスレッドがあれば、作らずにそれを返す（reused: true）。MCP の道だけ
  // 返す時は、そのスレッドの最初の投稿（作った人の普通の投稿）も返す（無ければ null）。呼び直した側が本文を書き直さなくて済むように
  if (opts && opts.reuseRecent) {
    // 題名の比べは JS で（D1 は LIKE・GLOB の型が長いと「pattern too complex」で断る。日本語の題名はすぐ超える）
    const { results: recent } = await env.DB.prepare(
      "SELECT id, title FROM @threads WHERE created_by = ? AND created_at >= strftime('%Y-%m-%dT%H:%M:%SZ','now','-60 seconds') ORDER BY id DESC LIMIT 20"
    ).bind(identity.keyId).all();
    const prev = (recent || []).find((r) => {
      if (r.title === title) return true;
      const m = /（([0-9]+)）$/.exec(r.title || "");
      return !!m && r.title === titleWithTail(title, m[0]);
    });
    if (prev) {
      const first = await env.DB.prepare(
        "SELECT id, author, author_key, body, created_at, reply_to_id, addressed_to, thread_id, kind, options, relay_from, via FROM @posts WHERE thread_id = ? AND author_key = ? AND kind IS NULL ORDER BY id LIMIT 1"
      ).bind(prev.id, identity.keyId).first();
      return { thread: await getThread(env, prev.id), post: first ? shapePost(first) : null, reused: true };
    }
  }


  const row = await env.DB.prepare(
    `INSERT INTO threads (@col title, status, board_ref, created_by, updated_by) VALUES (@val ?, 'new', ?, ?, ?) RETURNING id`
  ).bind(await uniqueTitle(env, title, 0), boardRef, identity.keyId, identity.keyId).first();
  await boardChanged(env, { latest_id: 0, threads_updated_at: isoNow() });
  const id = row.id;

  let post = null;
  if (body) post = await insertPost(env, identity, { body, threadId: id, addressed }, ctx);

  // 担当を付けて作った場合: オーナーは決め打ち、本人なら名乗り出、それ以外は提案になる
  if (assignee) {
    const action = identity.keyId === OWNER_KEY ? "set" : assignee === identity.keyId ? "claim" : "propose";
    await assignThread(env, identity, id, { action, to: assignee }, ctx);
  }
  return { thread: await getThread(env, id), post };
}


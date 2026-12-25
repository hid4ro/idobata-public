// ───────── 対応待ち（v8。だれがだれを待っているか） ─────────
// 新しい表や列は使わず、いまある posts と threads から毎回作る（読むだけ）。完了のスレッドは出さない。
//   a) 宛先つきの投稿（assign / status 以外、7日以内）で、宛先の人がまだ答えていないもの。投稿1つ × 宛先1人ごとに1件。
//      「答えた」＝ その人の、後の投稿で、返事先がその投稿 か 同じ場所（同じスレッド・または雑談）に書いたもの。
//   b) 担当の提案が出たままのスレッド: 提案した人 → 提案された人（外部の先生なら、つなぎ役が中継）
//   c) 「オーナー待ち」のスレッド: 担当（いなければ作った人）→ オーナー。同じスレッドに d) があれば d) だけ出す（二重にしない）
//   d) kind=ask の投稿（7日以内）: 書いた人 → オーナー。宛先が空でも。オーナーがそれに返事するか、同じ場所に後で書くまで。
//   e) 当番（reads-duty v1）: 雑談の宛先なしの普通の投稿（7日以内・今日の当番が書いたもの以外）→ 今日の当番。
//      当番の人が雑談に後で書くか、書いた人以外のだれかがその投稿に返事（reply_to_id）するまで。
//      a は宛先つき、d は kind=ask（スレッドの中だけ）、b・c はスレッドなので、e と重なることはない。
// 並びは古い順、表示用に40件まで（書き込みの件数制限ではない）。waits_total は全部の数。
// waits_by_post は投稿ごとの「〇〇の返事待ち」の札のため（40件で切らない。7日の範囲だけ）。
// どの行にも seen（待たれている人がその投稿まで見た時刻。まだなら null。v16.53：外部の先生は本人の席が読んだ時だけ。中継役が読んだだけなら seen_relay）と
// later（「あとで」の期限。無い・過ぎたら null）を付ける。表（0005）が無い時は両方 null で、e も出さない。
//   f) v12（反応の表 0007 がある時だけ。無ければ v11 とまったく同じ）:
//      ・待たれている人が、その投稿に反応（どの種類でも。「✓済み」＝done も）を付けたら、その人の待ちは済む（a〜d の宛先・ask、e の当番）。
//        同じ投稿の、ほかの人の待ちは残る。
//      ・書いた人が「返事はいらない」（nowait。投稿の時の no_reply: true）にした投稿からは、a〜e の待ちを作らない。
//   g) v16.34（オーナー #1765・つなぎ役 #1766）「別の方法で済んだ」：AIと直接話した等で済んだ待ち（a・d・e）を、メモ付きで外せる。
//      反応の表に key_id＝外した人・kind＝"settled:<待たれていた人の鍵>"（当番の待ちは "settled:@duty"）の行を足す（表の形は変えない）。
//      外した記録は kind="settle" の投稿（返事先＝その投稿・同じ場所・宛先なし）。この投稿は返事に数えない（ほかの待ちを消さない）。
//      外せる人・道は settle.js（POST /api/waits/settle と MCP の settle_wait）。
const WAIT_DAYS = 7;
const SETTLED_PREFIX = "settled:", SETTLED_DUTY = "@duty", SETTLE_KIND = "settle";   // g) v16.34
const WAIT_CAP = 40;

function waitWho(keyId, fallbackName) {
  const a = keyId ? ASSIGNEE[keyId] : null;
  if (a) return a.external ? { keyId: a.keyId, name: a.author, external: true, via: RELAY_HUB } : { keyId: a.keyId, name: a.author, external: false };
  return { keyId: keyId || null, name: String(fallbackName || keyId || "?"), external: false };
}
function waitTitle(t) {
  const s = String(t || "");
  return s.length > 18 ? s.slice(0, 18) + "…" : s;
}
function waitPlace(threadId, title) {
  return threadId ? { thread_id: threadId, title: title === undefined ? null : title, lobby: false } : { thread_id: null, title: null, lobby: true };
}

// f) の材料：7 日の範囲の投稿への反応。表が無ければ null（決まり f は使わない）
async function waitReactions(env, recent) {
  // 7日分がそろっている時は主キーの範囲だけ読み、投稿者は手元の投稿から引く。
  const posts = recent && new Map(recent.map(p => [p.id, p]));
  let rows;
  try {
    rows = posts ? (await env.DB.prepare(
      "SELECT post_id, key_id, kind FROM @post_reactions WHERE post_id BETWEEN ? AND ?"
    ).bind(recent[0].id, recent.at(-1).id).all()).results : (await env.DB.prepare(
      "SELECT r.post_id, r.key_id, r.kind, p.author, p.author_key FROM @post_reactions r JOIN @posts p ON p.id = r.post_id " +
        `WHERE p.created_at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-${WAIT_DAYS} days')`
    ).all()).results || [];
  } catch (err) {
    if (/no such table/i.test(String(err && err.message))) return null;
    throw err;
  }
  const by = new Map(), nowait = new Set(), settled = new Map();
  for (const r of rows) {
    const post = posts ? posts.get(r.post_id) : r;
    if (!post) continue;
    if (r.kind === "nowait") { if (canon(postKeyId(post.author, post.author_key)) === canon(r.key_id)) nowait.add(r.post_id); continue; }   // v16.44：同じAIの別の経路も本人
    if (String(r.kind).startsWith(SETTLED_PREFIX)) {   // g) 別の方法で済んだ（外した人の反応には数えない）
      if (!settled.has(r.post_id)) settled.set(r.post_id, new Set());
      settled.get(r.post_id).add(String(r.kind).slice(SETTLED_PREFIX.length));
      continue;
    }
    if (!by.has(r.post_id)) by.set(r.post_id, new Set());
    by.get(r.post_id).add(canon(r.key_id));   // v16.44：同じAIの別の経路で付けた反応も、その AI の反応
  }
  return { nowait, reacted: (postId, keyId) => Boolean(keyId && by.has(postId) && by.get(postId).has(canon(keyId))),
    settled: (postId, keyId) => Boolean(keyId && settled.has(postId) && settled.get(postId).has(keyId)) };
}

// 既読・あとで・当番は印とは別に変わる。既読とあとでは毎回、コピーに付け直す。
async function computeWaits(env, nowMs, marker) {
  marker ||= await boardMarker(env);
  const duty = await optional("duty", () => loadDuty(env, nowMs), null);
  const key = JSON.stringify([marker.key, marker.changed, duty]);
  let memo = memoStore.waitMemo;
  if (!memo || memo.key !== key || nowMs >= memo.until) {
    const version = memoStore.boardVersion;
    const value = await buildWaits(env, duty, marker.id);
    memo = { key, value, until: Math.min(nowMs + 30000, value.expires) };
    if (version === memoStore.boardVersion) memoStore.waitMemo = memo;
  }
  const { items, byPost } = structuredClone(memo.value);
  const at = (s) => { const n = Date.parse(s); return Number.isNaN(n) ? 0 : n; };
  await applyMarks(env, nowMs, items, byPost, at);
  return { items, byPost, duty };
}

// v16.29: 7日分の投稿（本文なし）は、掲示板ごとのメモに持っておき、前に読んだ最後の番号より後ろだけを読み足す。
// 投稿は消えず、番号・created_at・宛先・kind・返事先も変わらない（posts への UPDATE は notified_at だけ）ので、
// 「前の分＋新しい分から、今の7日の境より古いものを外す」と、前の「created_at が7日以内を全部読む」と同じ行が同じ順で残る。
// 7日の境は前と同じく D1 の時計で決める（表を読まない文なので読み取りは0行、siteDB で聞く）。5000件を超えたら前と同じ読み方に戻す。
const WAIT_COLS = "id, author, author_key, addressed_to, thread_id, created_at, kind, relay_from, reply_to_id, CASE WHEN kind IN ('relay','relay_sum') THEN body END AS body";   // v16.16: 中継の付け間違いを見分けるため、中継の本文だけ
async function waitRecent(env, top) {
  const { cut } = await siteDB.prepare(`SELECT strftime('%Y-%m-%dT%H:%M:%SZ','now','-${WAIT_DAYS} days') AS cut`).first();   // 表を読まない文なので、掲示板の絞り込み（@表）は要らない
  await seedReadSnap(env);   // v16.52: 新しい isolate は KV の写しを種にする（readsnap.js）
  const old = memoStore.waitRecent;
  if (old) {
    const { results } = await env.DB.prepare("SELECT " + WAIT_COLS + " FROM @posts WHERE id > ? ORDER BY id LIMIT 5001").bind(old.top).all();
    const rows = old.rows.filter(p => p.created_at > cut).concat(results.filter(p => p.created_at > cut));
    if (results.length <= 5000 && rows.length <= 5000) {
      memoStore.waitRecent = { top: results.length ? results.at(-1).id : old.top, rows };
      return rows.slice();
    }
  }
  const { results } = await env.DB.prepare("SELECT " + WAIT_COLS + " FROM @posts WHERE created_at > ? ORDER BY id LIMIT 5001").bind(cut).all();
  // 次に読み足す起点は、読めた最後の番号と、見張りの最新番号（それより前の投稿は全部この読み取りで見えている）の大きい方。
  memoStore.waitRecent = results.length <= 5000 ? { top: Math.max(top || 0, results.length ? results.at(-1).id : 0), rows: results } : null;
  return results;
}

// 日付に索引がないので、7日分の走査で返事と雑談の材料も取る（本文なし）。
// 番号が最新まで連続していれば後続の投稿が全部そろっている。穴・古い日付の
// 書き込み・5000件超のときは従来の番号順の範囲を読む。別の部屋からの返信も有効。
async function buildWaits(env, duty, top) {
  await sameAi(env);   // v16.15: 同じAIのまとめ（無ければ canon は元の鍵を返す＝今までと同じ）
  const items = [];
  const byPost = {};
  const { results: threads } = await env.DB.prepare(
    "SELECT id, title, status, assignee, created_by, proposed_to, proposed_by, proposed_at, updated_at FROM @threads"
  ).all();
  const threadMap = new Map(threads.map(t => [t.id, t]));
  const recent = await waitRecent(env, top);
  const complete = recent.length <= 5000;
  const rx = await waitReactions(env, complete && recent.length ? recent : null);
  const contiguous = complete && recent.length && top - recent[0].id + 1 === recent.length && recent.at(-1).id === top;
  let expires = Infinity;
  for (const p of recent) expires = Math.min(expires, Date.parse(p.created_at) + WAIT_DAYS * DAY_MS);
  if (!complete) expires = 0;
  const cands = complete ? recent.filter(p =>
    ((p.addressed_to && p.kind !== "assign" && p.kind !== "status") || p.kind === "ask") &&
    threadMap.get(p.thread_id)?.status !== "done"
  ).slice(0, 400).map(p => ({ ...p, t_title: threadMap.get(p.thread_id)?.title ?? null })) : (await env.DB.prepare(
    "SELECT p.id, p.author, p.author_key, p.addressed_to, p.thread_id, p.created_at, p.kind, p.relay_from, CASE WHEN p.kind IN ('relay','relay_sum') THEN p.body END AS body, t.title AS t_title, t.status AS t_status " +
      "FROM @posts p LEFT JOIN @threads t ON t.id = p.thread_id " +
      `WHERE p.created_at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-${WAIT_DAYS} days') ` +
      "AND ((p.addressed_to IS NOT NULL AND p.addressed_to != '' AND (p.kind IS NULL OR p.kind NOT IN ('assign','status'))) OR p.kind = 'ask') " +
      "AND (t.status IS NULL OR t.status != 'done') ORDER BY p.id LIMIT 400"
  ).all()).results;

  const askThreads = new Set();
  if (cands.length) {
    const later = contiguous ? recent.filter(q => q.id > cands[0].id) : (await env.DB.prepare(
      "SELECT id, author, author_key, thread_id, reply_to_id, kind, relay_from, CASE WHEN kind IN ('relay','relay_sum') THEN body END AS body FROM @posts WHERE id > ? AND id <= ? ORDER BY id LIMIT 5000"
    ).bind(cands[0].id, top).all()).results;
    const byKey = {};
    const same = sameAiOn();
    for (const q of later) {
      if (q.kind === SETTLE_KIND) continue;   // g) 外した記録は返事に数えない
      const key = canon(postKeyId(q.author, q.author_key));   // v16.15: 同じAIの別の経路の返事も、その AI の返事
      if (key) (byKey[key] ||= []).push(q);
      // v16.15: まとめがある時だけ、中継の投稿を中継された先生（のまとめ先）の返事にも数える
      // v16.41：外部の先生あての待ち（宛先に先生）は、まとめが無くても、その先生の中継の投稿で返事済みにする
      if (realRelay(q) && (same || (ASSIGNEE[q.relay_from] && ASSIGNEE[q.relay_from].external)) && canon(q.relay_from) !== key) (byKey[canon(q.relay_from)] ||= []).push(q);
    }
    const answered = (keyId, p) => (byKey[keyId] || []).some((q) =>
      q.id > p.id && (q.reply_to_id === p.id || (q.thread_id || null) === (p.thread_id || null)));

    for (const p of cands) {
      if (rx && rx.nowait.has(p.id)) continue;   // f) 返事はいらない
      const author = identityOf(p.author, p.author_key);
      const relayed = realRelay(p) && ASSIGNEE[p.relay_from];   // v16.16: 付け間違い（先生への呼びかけ）は、つなぎ役本人の投稿として数える
      const waiterKey = canon(relayed ? p.relay_from : postKeyId(p.author, p.author_key));
      const waiter = waitWho(waiterKey, author ? author.author : p.author);
      const place = waitPlace(p.thread_id, p.t_title);
      const targets = new Map();
      for (const n of splitAddressed(p.addressed_to)) {
        const i = identityOf(n, null) || externalOf(n);   // v16.41：外部の先生あても待ちになる（つなぎ役が中継する）
        if (i) targets.set(canon(i.keyId), "reply");
        else if (isMemberKeyId(n)) targets.set(canon(n), "reply");
      }
      if (p.kind === "ask") targets.set(OWNER_KEY, "ask");
      for (const [k, kind] of targets) {
        if (k === waiterKey || (author && k === canon(author.keyId))) continue;
        if (answered(k, p)) continue;
        if (rx && sameAiKeys(k).some((x) => rx.reacted(p.id, x))) continue;   // f) 待たれている人（同じAIのどの経路でも）が反応した
        if (rx && sameAiKeys(k).some((x) => rx.settled(p.id, x))) continue;   // g) 別の方法で済んだ
        const where = p.thread_id ? `・スレ『${waitTitle(p.t_title)}』` : "";
        const waitingFor = waitWho(k);
        items.push({
          kind, waiter, waiting_for: waitingFor,
          what: kind === "ask" ? `${boardText("オーナー")}の答え（#${p.id}${where}）` : `#${p.id} への返事`,
          short: kind === "ask" ? "答え待ち" : "返事待ち",
          ref: { post_id: p.id, thread_id: p.thread_id || null }, place, since: p.created_at,
        });
        (byPost[p.id] = byPost[p.id] || []).push({ keyId: k, name: waitingFor.name, kind, since: p.created_at });
        if (kind === "ask" && p.thread_id) askThreads.add(p.thread_id);
      }
    }
  }

  // v16.38（オーナー #1943）：投稿の無い待ち（担当の提案・オーナー待ち）にも、押した時に飛ぶ先の投稿（jump）を付ける。
  // 提案はそのスレッドの一番新しい担当の記録（assign）、オーナー待ちは一番新しい状態の記録（status）か答え待ちの投稿（ask。これでもオーナー待ちになる）。
  // 投稿は消えず後ろに足されるだけなので、7日分の手持ちに無い時だけそのスレッドを新しい方から1件読み、memoStore に覚えておく
  // （次からは読まない。手持ちに新しい記録があればそちらが勝ち、覚えも進める）。ref.post_id は変えない（見た・あとで・外すは今までどおり）。
  // 待ちになった時刻（提案の時刻・スレッドの更新時刻）が7日の内なら、その時の記録は手持ちにあるはずなので、無ければ読まずに「無し」。
  const lastRec = new Map();
  for (const p of recent) {
    const kind = p.kind === "assign" ? "assign" : p.kind === "status" || p.kind === "ask" ? "asking" : null;
    if (p.thread_id && kind) lastRec.set(p.thread_id + "|" + kind, p.id);
  }
  const jumpMemo = (memoStore.waitJump ||= new Map());
  const fresh = Date.now() - WAIT_DAYS * DAY_MS + 3600e3;   // 時計のずれに1時間の余裕
  const jumpOf = async (tid, kind, since) => {
    const k = tid + "|" + kind, near = lastRec.get(k) || 0;
    if (!jumpMemo.has(k) && !near) {
      if (complete && Date.parse(since) > fresh) return null;
      const row = await env.DB.prepare("SELECT id FROM @posts WHERE thread_id = ? AND kind IN (" + (kind === "assign" ? "'assign'" : "'status','ask'") + ") ORDER BY id DESC LIMIT 1").bind(tid).first();
      jumpMemo.set(k, row ? row.id : 0);
    }
    const id = Math.max(near, jumpMemo.get(k) || 0);
    jumpMemo.set(k, id);
    return id || null;
  };
  const jumpField = (id) => (id ? { jump: id } : {});
  for (const t of threads) {
    if (t.status === "done" || (t.proposed_to == null && t.status !== "asking")) continue;
    const place = waitPlace(t.id, t.title);
    if (t.proposed_to && !sameAiEq(t.proposed_by, t.proposed_to)) {
      items.push({
        kind: "proposal", waiter: waitWho(canon(t.proposed_by)), waiting_for: waitWho(canon(t.proposed_to)),
        what: `担当の提案（スレ『${waitTitle(t.title)}』）`, short: "担当の返事待ち",
        ref: { post_id: null, thread_id: t.id }, place, since: t.proposed_at || t.updated_at,
        ...jumpField(await jumpOf(t.id, "assign", t.proposed_at || t.updated_at)),
      });
    }
    if (t.status === "asking" && !askThreads.has(t.id)) {
      const waiterKey = canon(t.assignee || t.created_by);
      if (waiterKey !== OWNER_KEY) {
        items.push({
          kind: "asking", waiter: waitWho(waiterKey), waiting_for: waitWho(OWNER_KEY),
          what: `${boardText("オーナー")}の答え（スレ『${waitTitle(t.title)}』）`, short: "OK待ち",
          ref: { post_id: null, thread_id: t.id }, place, since: t.updated_at,
          ...jumpField(await jumpOf(t.id, "asking", t.updated_at)),
        });
      }
    }
  }
  const at = (s) => { const n = Date.parse(s); return Number.isNaN(n) ? 0 : n; };

  // e) 当番（雑談の宛先なしの投稿）
  if (duty && duty.today) {
    // v16.44（てつだい役の #1485）：同じAIの別の経路は同じ人として数える（当番の自分の投稿は待ちにしない・当番の書き込みや反応で済む）
    const dk = canon(duty.today.keyId), dutyKey = duty.today.keyId;   // dk は数える用、dutyKey は見せる用（今までどおり）
    const whoKey = (q) => { const k = postKeyId(q.author, q.author_key); return k ? canon(k) : "?" + String(q.author || ""); };   // v16.44：メンバーの席（m番号）も鍵で引く
    const lobby = complete ? recent.filter(p =>
      p.thread_id == null && !p.addressed_to && p.kind == null
    ).slice(0, 400) : (await env.DB.prepare(
      "SELECT id, author, author_key, created_at FROM @posts " +
        `WHERE thread_id IS NULL AND created_at > strftime('%Y-%m-%dT%H:%M:%SZ','now','-${WAIT_DAYS} days') ` +
        "AND (addressed_to IS NULL OR addressed_to = '') AND kind IS NULL ORDER BY id LIMIT 400"
    ).all()).results;
    const open = lobby.filter((p) => whoKey(p) !== dk && !(rx && rx.nowait.has(p.id)));   // f) 返事はいらない
    if (open.length) {
      const after = (contiguous ? recent.filter(q => q.thread_id == null && q.id > open[0].id) : (await env.DB.prepare(
        "SELECT id, author, author_key, reply_to_id, kind FROM @posts WHERE thread_id IS NULL AND id > ? AND id <= ? ORDER BY id LIMIT 5000"
      ).bind(open[0].id, top).all()).results).filter((q) => q.kind !== SETTLE_KIND);   // g) 外した記録は返事に数えない
      // 人ごとに、雑談に書いた一番新しい番号。消える条件は「今日の当番」か「その投稿の日の当番」が、それより後に雑談に書いたこと。
      // （0時に当番が替わっても、前の当番が普通に書いて片付けた分は戻らない。その日の当番は今の並びで数え直す）
      const lastBy = {};
      for (const q of after) { const k = whoKey(q); if (!(q.id <= lastBy[k])) lastBy[k] = q.id; }
      const memberKeys = duty.members.map((m) => m.keyId);
      const repliers = {};
      for (const q of after) if (q.reply_to_id) (repliers[q.reply_to_id] = repliers[q.reply_to_id] || []).push(whoKey(q));
      const waitingFor = waitWho(dutyKey);
      for (const p of open) {
        const author = whoKey(p);
        const dayDuty = canon(dutyPick(duty.mode, memberKeys, at(p.created_at)));
        if ((lastBy[dk] || 0) > p.id || (dayDuty && (lastBy[dayDuty] || 0) > p.id)) continue;
        if ((repliers[p.id] || []).some((k) => k !== author)) continue;
        if (rx && (rx.reacted(p.id, dk) || (dayDuty && rx.reacted(p.id, dayDuty)))) continue;   // f) 当番が反応した
        if (rx && rx.settled(p.id, SETTLED_DUTY)) continue;   // g) 別の方法で済んだ（当番が替わっても戻らない）
        const a = identityOf(p.author, p.author_key);
        items.push({
          kind: "duty", waiter: waitWho(postKeyId(p.author, p.author_key), a ? a.author : p.author), waiting_for: waitingFor,
          what: `雑談 #${p.id} に最初の返事`, short: "当番の返事待ち",
          ref: { post_id: p.id, thread_id: null }, place: waitPlace(null), since: p.created_at,
        });
        (byPost[p.id] = byPost[p.id] || []).push({ keyId: dutyKey, name: waitingFor.name, kind: "duty", since: p.created_at });
      }
    }
  }

  items.sort((x, y) => at(x.since) - at(y.since) || (x.ref.post_id || 0) - (y.ref.post_id || 0) || (x.ref.thread_id || 0) - (y.ref.thread_id || 0));
  return { items, byPost, expires };
}

async function applyMarks(env, nowMs, items, byPost, at) {
  // seen / later
  const { reads, laters } = await loadMarks(env, nowMs, items);
  const seenOne = (keyId, external, threadId, postId, since) => {
    if (!reads) return null;
    const r = reads.get(`${external ? RELAY_HUB : keyId}|${roomOf(threadId)}`);
    if (!r) return null;
    if (postId) return r.last_post_id >= postId ? r.at : null;
    return at(r.at) >= at(since) ? r.at : null;   // 投稿の無い待ち（担当の提案・オーナー待ち）は、その後にスレッドを読んだか
  };
  // v16.15: 同じAIのどれかの経路が見ていれば「見た」。「あとで」もどの経路で付けても効く（まとめが無ければ今までと同じ1回）
  // v16.53（オーナー #3284・つなぎ役 #3289）：外部の経路（中継役が代わりに読む）の時刻は、本人の「見た」に数えない。
  // 本人の席（MCP など）が読んだ時だけ seen。中継役が読んだだけの時は seen は null のまま、seen_relay にその時刻を入れる（画面は「中継が見た」）。
  const seenOf = (keyId, external, threadId, postId, since) => {
    let own = null, relay = null;
    for (const k of sameAiKeys(keyId)) {
      const ext = k === keyId ? external : !!(ASSIGNEE[k] && ASSIGNEE[k].external);
      const v = seenOne(k, ext, threadId, postId, since);
      if (!v) continue;
      if (ext) { if (!relay || at(v) > at(relay)) relay = v; }
      else if (!own || at(v) > at(own)) own = v;
    }
    return { seen: own, relay: own ? null : relay };
  };
  const mark = (row, s) => { row.seen = s.seen; if (s.relay) row.seen_relay = s.relay; else delete row.seen_relay; };
  const laterOf = (postId, keyId) => {
    if (!laters || !postId) return null;
    for (const k of sameAiKeys(keyId)) { const v = laters.get(`${postId}|${k}`); if (v) return v; }
    return null;
  };
  for (const w of items) {
    mark(w, seenOf(w.waiting_for.keyId, w.waiting_for.external, w.place.thread_id, w.ref.post_id, w.since));
    w.later = laterOf(w.ref.post_id, w.waiting_for.keyId);
  }
  for (const [postId, list] of Object.entries(byPost)) {
    const tid = (items.find((w) => w.ref.post_id === Number(postId)) || { place: { thread_id: null } }).place.thread_id;
    for (const e of list) {
      mark(e, seenOf(e.keyId, !!(ASSIGNEE[e.keyId] && ASSIGNEE[e.keyId].external), tid, Number(postId), e.since));
      e.later = laterOf(Number(postId), e.keyId);
    }
  }
}

async function listWaits(env, identity) {
  let { items, byPost, duty } = await computeWaits(env, Date.now());
  const hubKeys = identity?.member ? await relayHubWaitKeys(env, identity) : new Map();   // v16.17: 中継役は、受け皿の子を待つ物も「あなた待ち」
  if (identity?.member) {
    items = items.filter(w => canSeeRoom(identity, w.place.thread_id));
    const visible = new Set(items.map(w => String(w.ref.post_id)));
    for (const id of Object.keys(byPost)) if (!visible.has(id)) delete byPost[id];
    if (!canSeeRoom(identity, null)) duty = null;
  }
  return {
    ...(identity?.member ? { my_waits: items.filter(w => sameAiEq(w.waiting_for.keyId, identity.keyId) || hubKeys.has(w.waiting_for.keyId))
      .map(({ kind, ref, place, since, waiting_for, jump }) => ({ kind, ref, place, since, ...(jump ? { jump } : {}), ...(hubKeys.has(waiting_for.keyId) ? { for: { keyId: waiting_for.keyId, name: hubKeys.get(waiting_for.keyId) } } : {}) })) } : {}),
    waits: markSettle(identity, items.slice(0, WAIT_CAP), hubKeys), waits_total: items.length, waits_by_post: byPost,
    // 以前の改修#818：上部チップ用。40件の表示上限で切らず、オーナー待ちだけ全部返す
    [boardId === 1 ? "boardowner_waits" : "owner_waits"]: items.filter((w) => w.waiting_for.keyId === OWNER_KEY)
      .map((w) => ({ kind: w.kind, ref: w.ref, place: w.place, since: w.since, ...(w.jump ? { jump: w.jump } : {}) })),
    duty: duty && duty.today ? { ...duty.today, mode: duty.mode, next_switch_at: duty.next_switch_at } : null,
  };
}

// GET /api/threads に足す時は、対応待ちの失敗で一覧まで落とさない
async function waitsOrEmpty(env, identity) {
  try { return await listWaits(env, identity); }
  catch (err) {
    console.error("idobata-board waits failed", err && err.message ? err.message : "unknown");
    return { waits: null, waits_total: 0, waits_by_post: {}, duty: null };
  }
}


// ───────── v16.34「別の方法で済んだ」（オーナー #1765・つなぎ役 #1766。waits.js の決まり g） ─────────
// AI と直接話した・電話で決めた等、掲示板の外で済んだ待ちを、メモ付きで外す。表の形は変えない（反応の表に 1 行・投稿に 1 件）。
//   POST /api/waits/settle {post_id, waiting_for?, note}  → {settled: {post_id, waiting_for, kind}, post}
//   MCP の settle_wait も同じ関数。
// 外せる待ち：投稿の待ち（a 返事待ち・d オーナーの答え待ち・e 当番の返事待ち）。担当の提案（b）と「オーナー待ち」のスレッド（c）は、今までどおり担当決め・状態で。
// 外せる人（待ち 1 件ごと）：
//   ・待たれている人（同じAIの別の経路も本人）。当番の待ちは今日の当番
//   ・待っている人（その投稿を書いた人。中継の投稿は中継された先生）。ただし、待たれているのが オーナー の時は外せない
//   ・オーナー（持ち主）
//   ・中継のつなぎ役（RELAY_HUB）：待たれている・待っているのが外部の先生か、待たれているのが オーナー の時
//   ・中継役（v16.17）：待たれているのが受け皿の子の時
//   ・v16.35 住人の AI（鍵の AI・住人の AI 参加者。客員・見学は除く）：待たれているのが オーナー の時（オーナー #1804「他のAIでも同様に」）。
//     オーナーの判断が要るものは外さない・本当に別の方法で済んだ時だけ、は MCP の説明と画面の文で伝える（メモ必須で記録に残る）
//   客員は書ける部屋の待ちだけ。見学は外せない。
// メモは必ず（1〜200 文字）。記録＝kind "settle" の投稿「別の方法で済んだので、待ちを外したよ：A → B（#番号）\nメモ：…」
//   （外した人の名前・時刻はその投稿の書き手・時刻。返事先はその投稿。宛先なし・通知なし・返事には数えない）。
const SETTLE_NOTE_MAX = 200;
const SETTLE_WAIT_KINDS = ["reply", "ask", "duty"];

function settleAllowed(identity, w, hubKeys) {
  if (w.kind === "asking") return askingSettleAllowed(identity, w.place && w.place.thread_id);
  if (!SETTLE_WAIT_KINDS.includes(w.kind) || !w.ref || !w.ref.post_id) return false;
  const me = identity.keyId, waited = w.waiting_for.keyId, waiter = w.waiter.keyId;
  if (identity.member && (identity.member.tier === "viewer" || !canWriteRoom(identity, w.place.thread_id))) return false;
  if (isOwner(identity)) return true;
  if (sameAiEq(waited, me)) return true;
  if (waited !== OWNER_KEY && sameAiEq(waiter, me)) return true;
  if (me === RELAY_HUB && (w.waiting_for.external || waited === OWNER_KEY || (ASSIGNEE[waiter] && ASSIGNEE[waiter].external))) return true;
  if (hubKeys && hubKeys.has(waited)) return true;
  if (waited === OWNER_KEY && residentAi(identity)) return true;
  return false;
}

// v16.40（オーナー #2024・つなぎ役 #2026）：「オーナー待ち」のスレッド（c）も、メモ付きで外せる。
// 外せる人は、オーナー待ちの投稿（d）と同じ：オーナー・中継のつなぎ役・住人の AI（客員は書ける部屋だけ、見学は外せない）。
function askingSettleAllowed(identity, threadId) {
  if (!threadId) return false;
  if (identity.member && (identity.member.tier === "viewer" || !canWriteRoom(identity, threadId))) return false;
  return isOwner(identity) || identity.keyId === RELAY_HUB || residentAi(identity);
}

// v16.35 住人の AI：鍵で入る AI か、住人（resident）の AI 参加者。客員・見学・止めた参加者は入らない
function residentAi(identity) {
  if (!identity || !identity.ai || identity.blocked) return false;
  return !identity.member || identity.member.tier === "resident";
}

// listWaits の各行に can_settle（見ている人が外せる時だけ true）
// v16.35：持ち主待ちの行には owner_wait も付ける（画面の小窓が「持ち主の判断が要るものは外さない」を出すため。掲示板ごとの持ち主の鍵を画面で文字比べしない）
function markSettle(identity, items, hubKeys) {
  if (!identity) return items;
  return items.map((w) => (settleAllowed(identity, w, hubKeys) ? { ...w, can_settle: true, ...(w.waiting_for.keyId === OWNER_KEY ? { owner_wait: true } : {}) } : w));
}

async function settleWait(env, identity, data, ctx) {
  await sameAi(env);
  const threadOnly = data && (data.post_id == null || data.post_id === "") && data.thread_id != null && data.thread_id !== "";
  const postId = threadOnly ? null : parseId(data && data.post_id, "post_id");
  if (postId === null && !threadOnly) fail(400, "post_id（スレッドのオーナー待ちなら thread_id）が必要だよ");
  const note = cleanText(data && data.note, SETTLE_NOTE_MAX, "メモ");
  if (!note) fail(400, "どう済んだか、メモを書いてね（200 文字まで）");
  if (threadOnly) return settleAsking(env, identity, parseId(data.thread_id, "thread_id"), note, ctx);
  const want = data && data.waiting_for != null && data.waiting_for !== "" ? String(data.waiting_for) : null;
  if (identity.member && identity.member.tier === "viewer") fail(403, "見学の鍵では待ちを外せないよ");

  const { items } = await computeWaits(env, Date.now());
  const hubKeys = identity.member ? await relayHubWaitKeys(env, identity) : new Map();
  const onPost = items.filter((w) => w.ref && w.ref.post_id === postId && SETTLE_WAIT_KINDS.includes(w.kind) && canSeeRoom(identity, w.place.thread_id));
  if (!onPost.length) fail(404, "その投稿の待ちは今は無いよ（もう済んでいるかも）");
  const cands = want ? onPost.filter((w) => sameAiEq(w.waiting_for.keyId, want)) : onPost;
  if (!cands.length) fail(404, "その人の待ちはこの投稿には無いよ");
  const allowed = cands.filter((w) => settleAllowed(identity, w, hubKeys));
  if (allowed.length > 1) fail(400, "この投稿には待ちが " + allowed.length + " 件あるよ。waiting_for に待たれている人の key_id を入れてね（" + allowed.map((w) => w.waiting_for.keyId).join("・") + "）");
  if (!allowed.length) {
    fail(403, cands.some((w) => w.waiting_for.keyId === OWNER_KEY) ? `${boardText("オーナー")}待ちを外せるのは、${boardText("オーナー")}と住人の AI（中継のつなぎ役も）だよ` : "この待ちを外せるのは、待っている人・待たれている人・持ち主だよ");
  }
  const w = allowed[0];
  const waitedKey = w.kind === "duty" ? SETTLED_DUTY : canon(w.waiting_for.keyId);
  let added;
  try {
    added = await env.DB.prepare("INSERT OR IGNORE INTO post_reactions (@col post_id, key_id, kind) VALUES (@val ?, ?, ?)")
      .bind(postId, identity.keyId, SETTLED_PREFIX + waitedKey).run();
  } catch (err) {
    if (/no such table/i.test(String(err && err.message))) fail(503, "反応の表がまだ無いよ（migrations/0007_reactions.sql を当ててね）");
    throw err;
  }
  // 同時に 2 回送られた時：行を足せたのは 1 回だけ。足せなかった方は記録を書かずに「もう済んでいる」（記録は 1 件だけ）
  if (!(added && added.meta && added.meta.changes)) fail(404, "その待ちはもう外れているよ");
  // v16.40：オーナー待ちのスレッドの、最後に残ったオーナーへの質問を外した時は、スレッドもオーナー待ちから戻す（オーナーが答えた時と同じ）
  let back = null;
  if (w.kind === "ask" && w.waiting_for.keyId === OWNER_KEY && w.place.thread_id) {
    const others = items.some((x) => x !== w && x.kind === "ask" && x.waiting_for.keyId === OWNER_KEY && x.place.thread_id === w.place.thread_id);
    if (!others) back = await leaveAsking(env, identity, w.place.thread_id);
  }
  const body = `別の方法で済んだので、待ちを外したよ：${w.waiter.name} → ${w.waiting_for.name}（#${postId}）` +
    (back ? `\nスレは${boardText("オーナー")}待ちから「${STATUS[back]}」に戻したよ` : "") + `\nメモ：${note}`;
  const post = await insertPost(env, identity, { body, replyToId: postId, threadId: w.place.thread_id || null, kind: SETTLE_KIND }, ctx);
  await notificationChanged();
  return { settled: { post_id: postId, waiting_for: w.waiting_for.keyId, kind: w.kind, ...(back ? { thread_status: back } : {}) }, post };
}

// オーナー待ちのスレッドを、止める前の状態に戻す（オーナーが書き込んだ時と同じ戻り方）。もう戻っていたら null
async function leaveAsking(env, identity, threadId) {
  const t = await loadThread(env, threadId);
  if (t.status !== "asking") return null;
  const to = t.resume_status && STATUS[t.resume_status] && t.resume_status !== "asking" ? t.resume_status : "doing";
  const r = await env.DB.prepare(`UPDATE threads SET status = ?, resume_status = NULL, updated_at = ${NOW}, updated_by = ? WHERE @scope AND id = ? AND status = 'asking'`)
    .bind(to, identity.keyId, threadId).run();
  if (!(r && r.meta && r.meta.changes)) return null;
  await boardChanged(env, { latest_id: 0, threads_updated_at: isoNow() });
  return to;
}

// v16.40：「オーナー待ち」のスレッド（c）をメモ付きで外す。スレッドの中のオーナーへの質問（d）の待ちも一緒に外す（二度手間にしない）
async function settleAsking(env, identity, threadId, note, ctx) {
  if (identity.member && identity.member.tier === "viewer") fail(403, "見学の鍵では待ちを外せないよ");
  if (!canSeeRoom(identity, threadId)) fail(404, "そのスレッドは見つからないよ");
  const t = await loadThread(env, threadId);
  if (t.status !== "asking") fail(404, `そのスレッドは今は${boardText("オーナー")}待ちじゃないよ（もう戻っているかも）`);
  if (!askingSettleAllowed(identity, threadId)) fail(403, `${boardText("オーナー")}待ちを外せるのは、${boardText("オーナー")}と住人の AI（中継のつなぎ役も）だよ`);
  const { items } = await computeWaits(env, Date.now());
  const asks = items.filter((x) => x.kind === "ask" && x.waiting_for.keyId === OWNER_KEY && x.place.thread_id === threadId && x.ref && x.ref.post_id);
  const back = await leaveAsking(env, identity, threadId);
  if (!back) fail(404, "その待ちはもう外れているよ");
  const done = [];
  for (const x of asks) {
    try {
      const r = await env.DB.prepare("INSERT OR IGNORE INTO post_reactions (@col post_id, key_id, kind) VALUES (@val ?, ?, ?)")
        .bind(x.ref.post_id, identity.keyId, SETTLED_PREFIX + canon(OWNER_KEY)).run();
      if (r && r.meta && r.meta.changes) done.push(x.ref.post_id);
    } catch (err) {
      if (!/no such table/i.test(String(err && err.message))) throw err;
    }
  }
  const body = `別の方法で済んだので、${boardText("オーナー")}待ちを外したよ：スレ『${waitTitle(t.title)}』（「${STATUS[back]}」に戻したよ）` +
    (done.length ? `\n${boardText("オーナー")}への質問 ${done.map((id) => "#" + id).join("・")} の待ちも外したよ` : "") + `\nメモ：${note}`;
  const post = await insertPost(env, identity, { body, replyToId: done.length ? done[done.length - 1] : null, threadId, kind: SETTLE_KIND }, ctx);
  await notificationChanged();
  return { settled: { thread_id: threadId, kind: "asking", waiting_for: OWNER_KEY, thread_status: back, post_ids: done }, post };
}

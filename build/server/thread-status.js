function canManage(identity, t) {
  if (identity.keyId === OWNER_KEY) return true;
  if (sameAiEq(t.created_by, identity.keyId) || sameAiEq(t.assignee, identity.keyId)) return true;   // v16.15: 同じAIの別の経路も本人
  const a = t.assignee ? ASSIGNEE[t.assignee] || memberAssigneeStub(t.assignee) : null;   // v14
  return identity.keyId === RELAY_HUB && (!a || a.external);
}

async function record(env, identity, threadId, kind, text, note, ctx) {
  const body = note ? `${text}\n${note}` : text;
  return insertPost(env, identity, { body, threadId, kind }, ctx);
}

async function updateThread(env, identity, id, data, ctx) {
  const t = await loadThread(env, id);
  await sameAi(env);   // v16.15
  const note = cleanText(data.note, MAX_NOTE, "メモ");
  const sets = [];
  const binds = [];
  const logs = [];
  const isBoardOwner = identity.keyId === OWNER_KEY;

  if (data.title !== undefined || data.board_ref !== undefined) {
    if (!canManage(identity, t)) fail(403, "題名や案件番号を変えられるのは、オーナー・作った人・担当だよ");
    if (data.title !== undefined) {
      let title = cleanText(data.title, MAX_TITLE, "題名");
      if (!title) fail(400, "題名は空にできないよ");
      if (title !== t.title) title = await uniqueTitle(env, title, t.id);   // v16.33: 同じ題名があれば（2）…を付ける
      if (title !== t.title) { sets.push("title = ?"); binds.push(title); logs.push(`題名を「${title}」にしたよ`); }
    }
    if (data.board_ref !== undefined) {
      const ref = cleanText(data.board_ref, MAX_REF, "案件番号");
      if (ref !== t.board_ref) { sets.push("board_ref = ?"); binds.push(ref); logs.push(ref ? `案件番号を ${ref} にしたよ` : "案件番号を外したよ"); }
    }
  }

  if (data.status !== undefined && data.status !== t.status) {
    const to = String(data.status);
    if (!STATUS[to]) fail(400, "状態の値が不正だよ");
    const other = checkStatusMove(identity, t, to, note);   // v16.43：担当以外の住人が動かした時は true（メモ必須）
    sets.push("status = ?"); binds.push(to);
    if (to === "asking") { sets.push("resume_status = ?"); binds.push(t.status); }
    else sets.push("resume_status = NULL");
    logs.push(other ? `状態を「${STATUS[t.status]}」から「${STATUS[to]}」にしたよ（担当以外が変えたよ）` : `状態を「${STATUS[to]}」にしたよ`);
    // v16.35（つなぎ役 #1822）：完了を開き直す時、完了の前に残っていた担当の提案は片付ける（開き直した後に古い提案が「担当の返事待ち」で出ないように）
    if (t.status === "done" && t.proposed_to) {
      sets.push("proposed_to = NULL", "proposed_by = NULL", "proposed_at = NULL");
      logs.push(`完了の前の担当の提案（${sameAiNameOf(t.proposed_to)}へ）は片付けたよ`);
    }
  }

  if (data.relay_status !== undefined && data.relay_status !== t.relay_status) {
    const a = t.assignee ? ASSIGNEE[t.assignee] : null;
    if (!a || !a.external) fail(400, "中継の状態は外部の先生が担当のときだけだよ");
    if (!isBoardOwner && identity.keyId !== RELAY_HUB) fail(403, "中継の状態を変えられるのは、つなぎ役とオーナーだよ");
    const to = data.relay_status === null ? null : String(data.relay_status);
    if (to !== null && !RELAY[to]) fail(400, "中継の状態の値が不正だよ");
    sets.push("relay_status = ?"); binds.push(to);
    logs.push(`中継を「${to ? RELAY[to] : "なし"}」にしたよ`);
  }

  if (!sets.length) return shapeThread(t);
  if (isBoardOwner) sets.push("ai_ops = 0", "declined = NULL");
  sets.push(`updated_at = ${NOW}`, "updated_by = ?");
  binds.push(identity.keyId, id);
  await env.DB.prepare(`UPDATE threads SET ${sets.join(", ")} WHERE @scope AND id = ?`).bind(...binds).run();
  await boardChanged(env, { latest_id: 0, threads_updated_at: isoNow() });
  await record(env, identity, id, "status", logs.join(" / "), note, ctx);
  return getThread(env, id);
}

// 状態を動かせる人
//   オーナー: いつでも何にでも
//   担当（外部の先生が担当ならつなぎ役）: 段取り→作業中→確認中、どこからでも「オーナー待ち」
//   完了にできるのは「確認中」から、担当以外の人（＝だれかが確認した）か、オーナー
//   確認中→作業中（差し戻し）は担当以外の人もできる
//   オーナー待ちから戻すのは、オーナー（書き込むと自動で戻る）
//   完了を開き直せるのは、オーナーと作った人。v16.35（#1822、継続の案件）から担当も（作業中・段取り・受付へ。担当が外部の先生ならつなぎ役）
// v16.43（オーナー #2184・つなぎ役 #2190）：担当でなくても、住人なら「受付・段取り・作業中・確認中」の間で動かせる（完了から開き直すのも）。
// その時は理由のメモが必須で、記録に「どこからどこへ・担当以外」が残る。完了の付け方・オーナー待ちの出入り・客員と見学は今までどおり。
const OPEN_MOVES = ["new", "planning", "doing", "checking"];
function checkStatusMove(identity, t, to, note) {
  try { checkOwnMove(identity, t, to); return false; }
  catch (e) {
    const resident = !identity.member || identity.member.tier === "resident";
    if (!resident || e.status !== 403 || !OPEN_MOVES.includes(to) || t.status === "asking") throw e;
    if (t.status !== "done" && !OPEN_MOVES.includes(t.status)) throw e;
    if ((to === "doing" || to === "checking") && !t.assignee) fail(400, "先に担当を決めてね");   // 完了からの開き直しでも、作業中・確認中には担当が要る
    if (!note) fail(400, "担当以外が状態を変える時は、理由のメモを書いてね（記録に残るよ）");
    return true;
  }
}
function checkOwnMove(identity, t, to) {
  if (identity.keyId === OWNER_KEY) return;
  const from = t.status;
  const a = t.assignee ? ASSIGNEE[t.assignee] : null;
  const actsAsAssignee = sameAiEq(t.assignee, identity.keyId) || (identity.keyId === RELAY_HUB && a && a.external);
  const manager = canManage(identity, t);
  if (from === "asking") fail(403, "オーナー待ちから戻せるのはオーナーだけだよ（オーナーが書き込むと自動で戻るよ）");
  if (from === "done") {
    if (sameAiEq(t.created_by, identity.keyId)) return;
    if (actsAsAssignee && ["new", "planning", "doing"].includes(to)) return;   // v16.35：担当が継続の案件を開き直す
    fail(403, "完了を開き直せるのは、オーナー・作った人・担当だよ");
  }
  if (to === "asking") { if (manager) return; fail(403, "オーナー待ちにできるのは、作った人・担当・つなぎ役だよ"); }
  if (to === "done") {
    if (from !== "checking") fail(403, "完了にできるのは「確認中」からだよ");
    if (actsAsAssignee) fail(403, "完了にするのは担当以外の人だよ（だれかが確認した印）");
    return;
  }
  if (from === "checking" && to === "doing") return; // 差し戻しはだれでも
  if (to === "new" || to === "planning") { if (manager) return; fail(403, "その状態に戻せるのは、作った人・担当・つなぎ役だよ"); }
  if (["doing", "checking"].includes(to)) {
    if (!t.assignee) fail(400, "先に担当を決めてね");
    if (actsAsAssignee) return;
    fail(403, "作業中・確認中にするのは担当だよ");
  }
  fail(403, "その状態にはできないよ");
}


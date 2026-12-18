/* ── 引き出し：担当・新しいスレッド・編集 ── */
var pickMode = null;
function pickPills(container, name, list, checked, withAv) {
  container.innerHTML = list.map(function (a) {
    return '<label class="pill" style="--pc:' + (a.color || pal(a.keyId).c) + '"><input type="radio" name="' + name + '" value="' + esc(a.keyId) + '"' +
      (a.keyId === checked ? ' checked' : '') + (a.disabled ? ' disabled' : '') + '><span>' + (withAv && a.keyId ? av(a.keyId, 24, a.author) : '') + esc(a.author) + (a.disabled ? '（断った）' : '') + '</span></label>';
  }).join('');
}
function openPick(t, mode) {
  pickMode = mode;
  var declined = t.declined || [];
  var list = pubAssignees(CFG.assignees).filter(function (a) { return mode === 'set' || (a.keyId !== S.viewer && a.keyId !== t.assignee && a.keyId !== t.proposed_to); })
    .map(function (a) { return Object.assign({}, a, { color: pal(a.keyId).c, disabled: mode !== 'set' && declined.indexOf(a.keyId) >= 0 }); });
  if (mode === 'set') list.push({ keyId: '', author: '未定に戻す', color: '#5c4d42' });
  pickPills($('pick-list'), 'pick', list, mode === 'set' ? t.assignee : null, true);
  $('pick-title').textContent = mode === 'set' ? '担当を決める（上書き）' : mode === 'push' ? '断って、だれを推す？' : '担当を提案';
  $('pick-note').value = ''; $('pick-err').textContent = '';
  $('pick-sheet').showModal();
}
$('pick-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var t = threadOf(tidOf(roomKey()));
  var sel = document.querySelector('input[name="pick"]:checked');
  if (!sel) { $('pick-err').textContent = 'だれかを選んでね'; return; }
  var action = pickMode === 'push' ? 'decline' : pickMode;
  var go = $('pick-form').querySelector('button[type="submit"]');
  if (!syncStart(go)) return;   // v16.35（#1818）
  api('/api/threads/' + t.id + '/assign', { method: 'POST', body: JSON.stringify({ action: action, to: sel.value || null, note: $('pick-note').value }) })
    .then(function () { syncEnd(go, true); setTimeout(function () { $('pick-sheet').close(); syncEnd(go, false); }, 500); toast('反映したよ（記録も残したよ）'); return load({ own: true }); })
    .catch(function (err) { syncEnd(go, false); $('pick-err').textContent = err.message; });
});
function openNew() {
  $('new-title').value = ''; $('new-body').value = ''; $('new-ref').value = ''; $('new-err').textContent = '';
  var list = [{ keyId: '', author: 'おまかせ（未定）', color: '#5c4d42' }].concat(pubAssignees(CFG.assignees));
  pickPills($('new-assignees'), 'new-as', list, '', true);
  $('new-sheet').showModal();
  setTimeout(function () { $('new-title').focus(); }, 50);
}
$('new-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var sel = document.querySelector('input[name="new-as"]:checked');
  api('/api/threads', { method: 'POST', body: JSON.stringify({ title: $('new-title').value, body: $('new-body').value, board_ref: $('new-ref').value, assignee: sel && sel.value ? sel.value : null }) })
    .then(function (data) { $('new-sheet').close(); toast('「' + short(data.thread.title, 16) + '」を作ったよ'); S.threads.push(data.thread); goTo('T' + data.thread.id); })
    .catch(function (err) { $('new-err').textContent = err.message; });
});
// v16.43（オーナー #2184）：担当でない住人は「状態を変える」から、受付・段取り・作業中・確認中（と、確認中からの完了）を選べる。理由のメモは必須
var EDIT_MODE = 'edit';
function editMode(mode) {
  EDIT_MODE = mode;
  var st = mode === 'status';
  $('edit-h').textContent = st ? '状態を変える' : 'スレッドを編集';
  $('edit-title-l').hidden = st; $('edit-ref-l').hidden = st;
  $('edit-note-l').textContent = st ? '理由（担当以外が変える時は必須。記録に残るよ）' : 'ひとこと（任意。記録に残るよ）';
  $('edit-note').required = st;
}
function statusChoices(t) {
  var out = [t.status];
  if (t.status !== 'asking') ['new', 'planning', 'doing', 'checking'].forEach(function (k) { if (k !== t.status && (t.assignee || (k !== 'doing' && k !== 'checking'))) out.push(k); });
  if (t.status === 'checking' && !actsAsAssignee(t)) out.push('done');
  return Object.keys(CFG.status).filter(function (k) { return out.indexOf(k) >= 0; });
}
function openStatus(t) {
  $('edit-title').value = t.title; $('edit-ref').value = t.board_ref || ''; $('edit-note').value = ''; $('edit-err').textContent = '';
  editMode('status');
  pickPills($('edit-status'), 'edit-st', statusChoices(t).map(function (k) { return { keyId: k, author: CFG.status[k], color: ST_COLOR[k] || '#5c4d42' }; }), t.status);
  $('edit-relay-wrap').hidden = true;
  $('edit-sheet').showModal();
}
function openEdit(t) {
  editMode('edit');
  $('edit-title').value = t.title; $('edit-ref').value = t.board_ref || ''; $('edit-note').value = ''; $('edit-err').textContent = '';
  pickPills($('edit-status'), 'edit-st', Object.keys(CFG.status).map(function (k) { return { keyId: k, author: CFG.status[k], color: ST_COLOR[k] || '#5c4d42' }; }), t.status);
  $('edit-relay-wrap').hidden = !t.assignee_external;
  pickPills($('edit-relay'), 'edit-rl', Object.keys(CFG.relay).map(function (k) { return { keyId: k, author: CFG.relay[k], color: RELAY_COLOR[k] }; }), t.relay_status);
  $('edit-sheet').showModal();
}
$('edit-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var t = threadOf(tidOf(roomKey()));
  var body = {};
  if ($('edit-title').value.trim() !== t.title) body.title = $('edit-title').value;
  if (($('edit-ref').value.trim() || null) !== (t.board_ref || null)) body.board_ref = $('edit-ref').value;
  var st = document.querySelector('input[name="edit-st"]:checked');
  if (st && st.value !== t.status) body.status = st.value;
  var rl = document.querySelector('input[name="edit-rl"]:checked');
  if (EDIT_MODE !== 'status' && t.assignee_external && rl && rl.value !== t.relay_status) body.relay_status = rl.value;
  if (!Object.keys(body).length) { $('edit-sheet').close(); return; }
  if ($('edit-note').value.trim()) body.note = $('edit-note').value;
  var go = $('edit-form').querySelector('button[type="submit"]');
  if (!syncStart(go)) return;   // v16.35（#1818）
  api('/api/threads/' + t.id, { method: 'PATCH', body: JSON.stringify(body) })
    .then(function () { syncEnd(go, true); setTimeout(function () { $('edit-sheet').close(); syncEnd(go, false); }, 500); toast('反映したよ（記録も残したよ）'); return load({ own: true }); })
    .catch(function (err) { syncEnd(go, false); $('edit-err').textContent = err.message; });
});
['new-title', 'edit-title'].forEach(function (id) { $(id).maxLength = CFG.maxTitle; });
['new-body'].forEach(function (id) { $(id).maxLength = CFG.maxBody; });
['new-ref', 'edit-ref'].forEach(function (id) { $(id).maxLength = CFG.maxRef; });
['pick-note', 'edit-note'].forEach(function (id) { $(id).maxLength = CFG.maxNote; });
bodyEl.maxLength = CFG.maxBody;


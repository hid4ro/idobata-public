/* ── 〇〇の代わりに書く（型4・持ち主）── */
var RELAY_ID = null;
function openRelay(id, name) {
  RELAY_ID = id;
  $('relay-h').textContent = name + 'の代わりに書く';
  $('relay-body').value = ''; $('relay-reply').value = ''; $('relay-noreply').checked = false; $('relay-err').textContent = '';
  $('relay-act').value = '';
  $('relay-thread').innerHTML = '<option value="">雑談</option>' + S.threads.filter(function (t) { return t.status !== 'done'; }).map(function (t) { return '<option value="' + t.id + '">T' + t.id + ' ' + esc(short(t.title, 24)) + '</option>'; }).join('');
  var cur = tidOf(roomKey()); if (cur) $('relay-thread').value = String(cur);
  $('relay-sheet').showModal();
}
$('relay-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var tid = Number($('relay-thread').value) || null, act = $('relay-act').value, body = $('relay-body').value.trim();
  var jobs = [];
  if (body) jobs.push(function () { return api('/api/members/' + RELAY_ID + '/relay', { method: 'POST', body: JSON.stringify({ body: body, thread_id: tid, reply_to_id: Number($('relay-reply').value) || null, no_reply: $('relay-noreply').checked }) }); });
  if (act) { if (!tid) { $('relay-err').textContent = '担当の返事はスレッドを選んでね'; return; } jobs.push(function () { return api('/api/members/' + RELAY_ID + '/relay-assign', { method: 'POST', body: JSON.stringify({ thread_id: tid, action: act }) }); }); }
  if (!jobs.length) { $('relay-err').textContent = '下書きを貼ってね'; return; }
  jobs.reduce(function (p, j) { return p.then(j); }, Promise.resolve()).then(function () { $('relay-sheet').close(); toast('中継したよ'); load({ own: true }); }).catch(function (err) { $('relay-err').textContent = err.message; });
});


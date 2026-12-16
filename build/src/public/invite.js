/* ── 人を招く（持ち主）：招待コードは 1 回だけ ── */
var INV_CODE = null;
var inviteSession;
function openInvite() {
  inviteSession = {};
  INV_CODE = null;
  $('inv-form').hidden = false; $('inv-done').hidden = true; $('inv-err').textContent = '';
  $('inv-name').value = ''; document.querySelector('input[name="inv-tier"][value="resident"]').checked = true;
  $('inv-access').hidden = false;
  $('inv-access').innerHTML = familySwitch('inv-family', true);
  $('invite-sheet').showModal();
}
$('inv-form').addEventListener('change', function (e) {
  if (e.target.name === 'inv-tier') $('inv-access').hidden = e.target.value !== 'resident';
});
$('inv-form').addEventListener('submit', function (e) {
  e.preventDefault();
  var session = inviteSession;
  var tier = document.querySelector('input[name="inv-tier"]:checked').value;
  api('/api/invites', { method: 'POST', body: JSON.stringify({ name: $('inv-name').value, tier: tier, family: tier === 'resident' && !!($('inv-family') && $('inv-family').checked), scope: tier === 'viewer' ? 'lobby' : undefined }) }).then(function (r) {
    if (inviteSession !== session || !$('invite-sheet').open) return;
    INV_CODE = r.code;
    $('inv-code').textContent = r.code;
    $('inv-who').textContent = r.invite.name;
    $('inv-until').textContent = new Date(r.invite.expires_at).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    $('inv-form').hidden = true; $('inv-done').hidden = false;
    $('inv-copy').focus();
  }).catch(function (err) { $('inv-err').textContent = err.message; });
});
$('inv-copy').addEventListener('click', function () { if (INV_CODE) pubCopy(INV_CODE, $('inv-copy'), '招待コードをコピーしたよ。別の連絡手段で伝えてね'); });
$('invite-sheet').addEventListener('close', function () { if ($('invite-sheet').open) return; INV_CODE = null; $('inv-code').textContent = ''; });


async function usePasskey(register, button, feedback, password) {
  var endpoint = '/api/passkey/' + (register ? 'register' : 'login');
  function decode(text) {
    return Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')), function (c) { return c.charCodeAt(0); });
  }
  function encode(bytes) {
    return btoa(String.fromCharCode.apply(null, new Uint8Array(bytes))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
  }
  async function post(path, data) {
    var r = await fetch(path, {method:'POST',headers:{'x-board-ui':'1','content-type':'application/json'},body:JSON.stringify(data)});
    var result = await r.json();
    if (!r.ok) throw new Error(result.error);
    return result;
  }
  button.disabled = true;
  feedback.textContent = '';
  try {
    if (!window.PublicKeyCredential) throw new Error('このブラウザではパスキーが使えないよ。');
    var opts = await post(endpoint + '-options', register ? {password:password} : {});
    opts.challenge = decode(opts.challenge);
    if (register) {
      opts.user.id = decode(opts.user.id);
      opts.excludeCredentials.forEach(function (c) { c.id = decode(c.id); });
    }
    var key = register ? await navigator.credentials.create({publicKey:opts}) : await navigator.credentials.get({publicKey:opts});
    var data = { id: key.id };
    ['clientDataJSON','attestationObject','authenticatorData','signature','userHandle'].forEach(function (k) {
      if (key.response[k]) data[k] = encode(key.response[k]);
    });
    await post(endpoint, data);
    if (register) {
      feedback.textContent = 'パスキーを登録したよ。';
      return true;
    }
    location.replace('/');
  } catch (err) {
    feedback.textContent = err.name === 'Error' ? err.message : 'パスキーの操作を完了できなかったよ。もう一度試してね。';
  } finally { button.disabled = false; }
}
if ($('passkey-login')) $('passkey-login').onclick = function () { usePasskey(false, this, $('key-err')); };
if ($('passkey-box')) {
  var keyForm = $('passkey-form'), passwordForm = $('account-password');
  var keyResult = $('passkey-result'), passwordResult = $('password-result');
  var listRequest = 0;
  async function refreshPasskeys() {
    var list = $('passkey-list'), request = ++listRequest;
    list.replaceChildren();
    try {
      var data = await api('/api/passkey/list');
      if (request !== listRequest) return;
      data.passkeys.forEach(function (key) {
        var item = document.createElement('li'), remove = document.createElement('button');
        var date = new Date(key.created_at).toLocaleString('ja-JP', { dateStyle:'short', timeStyle:'short' });
        remove.type = 'button';
        remove.className = 'btn ghost';
        remove.textContent = '消す';
        remove.onclick = async function () {
          if (!keyForm.reportValidity()) return;
          remove.disabled = true;
          keyResult.textContent = '';
          var body = JSON.stringify({id:key.id, password:$('passkey-password').value});
          keyForm.reset();
          try {
            await api('/api/passkey/delete', {method:'POST', body:body});
            keyResult.textContent = 'パスキーを消したよ。';
            await refreshPasskeys();
          } catch (err) { keyResult.textContent = err.message; }
          finally { remove.disabled = false; }
        };
        item.append('登録日 ' + date + ' ', remove);
        list.append(item);
      });
    } catch (err) {
      if (request === listRequest) keyResult.textContent = 'パスキーの一覧を読み込めなかったよ。';
    }
  }
  $('me-btn').addEventListener('click', function () {
    if (!$('passkey-box').hidden) refreshPasskeys();
  });
  $('menu-sheet').addEventListener('close', function () {
    keyForm.reset();
    passwordForm.reset();
    keyResult.textContent = passwordResult.textContent = '';
  });
  keyForm.onsubmit = async function (e) {
    e.preventDefault();
    var password = $('passkey-password').value;
    keyForm.reset();
    if (await usePasskey(true, $('passkey-add'), keyResult, password)) await refreshPasskeys();
  };
  passwordForm.onsubmit = async function (e) {
    e.preventDefault();
    var button = $('password-change'), remove = $('password-remove-passkeys').checked;
    var body = JSON.stringify({current:$('password-current').value, next:$('password-next').value,
      confirm:$('password-confirm').value, removePasskeys:remove});
    button.disabled = true;
    passwordResult.textContent = '';
    try {
      await api('/api/account/password', {method:'POST', body:body});
      passwordForm.reset();
      keyForm.reset();
      keyResult.textContent = '';
      passwordResult.textContent = remove ? '合言葉を変えて、パスキーもすべて消したよ。' : '合言葉を変えたよ。';
      if (remove) await refreshPasskeys();
    } catch (err) { passwordResult.textContent = err.message; }
    finally { button.disabled = false; }
  };
}

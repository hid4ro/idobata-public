/* ── 添付（v7 と同じ流れ：選んだらすぐ上げて、送る時は番号だけ付ける。写真は長い辺 2560px に縮める） ── */
var attachments = [];
var attachBtn = $('attach'), attachInput = $('attach-input'), attachList = $('attach-list');
function renderAttachments() {
  attachList.innerHTML = attachments.map(function (a, i) {
    var ext = (a.name.match(/\.([A-Za-z0-9]{1,5})$/) || [0, 'FILE'])[1].toUpperCase();
    var th = a.preview ? '<img src="' + a.preview + '" alt="">' : '<span class="ext" aria-hidden="true">' + esc(ext) + '</span>';
    var st = a.error ? a.error : a.id ? sizeText(a.size) + '・貼れたよ' : '上げてるよ ' + Math.round(a.pct || 0) + '%';
    return '<li class="chip' + (a.error ? ' err' : '') + '">' + th + '<span class="cm"><span class="fn">' + esc(a.name) + '</span><small>' + esc(st) + '</small></span>' +
      '<button class="x" type="button" data-rm="' + i + '" aria-label="' + esc(a.name) + ' を外す"><svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3 3l8 8M11 3l-8 8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg></button>' +
      (!a.id && !a.error ? '<span class="bar" aria-hidden="true"><i style="--pct:' + Math.round(a.pct || 0) + '%"></i></span>' : '') + '</li>';
  }).join('');
  syncSend();
}
function clearAttachments() {
  attachments.forEach(function (a) { if (a.xhr && !a.id) a.xhr.abort(); if (a.preview) URL.revokeObjectURL(a.preview); });
  attachments.length = 0; renderAttachments();
}
attachList.addEventListener('click', function (e) {
  var b = e.target.closest('[data-rm]');
  if (!b) return;
  var a = attachments.splice(Number(b.dataset.rm), 1)[0];
  if (a) { if (a.xhr && !a.id) a.xhr.abort(); if (a.preview) URL.revokeObjectURL(a.preview); toast(a.name + ' を外したよ'); }
  renderAttachments();
  (attachList.querySelector('.x') || attachBtn).focus();
});
function imageSize(file) {
  return new Promise(function (resolve) {
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function () { resolve({ img: img, url: url, w: img.naturalWidth, h: img.naturalHeight }); };
    img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });
}
function videoSize(file) {
  return new Promise(function (resolve) {
    var v = document.createElement('video'), url = URL.createObjectURL(file), done = false;
    var fin = function (r) { if (done) return; done = true; URL.revokeObjectURL(url); resolve(r); };
    v.preload = 'metadata'; v.muted = true;
    v.onloadedmetadata = function () { fin({ w: v.videoWidth, h: v.videoHeight }); };
    v.onerror = function () { fin(null); };
    setTimeout(function () { fin(null); }, 4000);
    v.src = url;
  });
}
function prepare(file) {
  var out = { blob: file, name: file.name || 'file', w: null, h: null, preview: null };
  if (/^image\/(jpeg|png|webp)$/.test(file.type)) {
    return imageSize(file).then(function (m) {
      if (!m) return out;
      out.w = m.w; out.h = m.h;
      var long = Math.max(m.w, m.h);
      var next = Promise.resolve();
      if (long > 2560 || file.size > 4 * 1024 * 1024) {
        var k = Math.min(1, 2560 / long), c = document.createElement('canvas');
        c.width = Math.round(m.w * k); c.height = Math.round(m.h * k);
        c.getContext('2d').drawImage(m.img, 0, 0, c.width, c.height);
        var type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
        next = new Promise(function (r) { c.toBlob(r, type, 0.86); }).then(function (blob) {
          if (blob && blob.size < file.size) { out.blob = blob; out.w = c.width; out.h = c.height; if (type === 'image/jpeg') out.name = out.name.replace(/\.(png|webp|jpe?g)$/i, '') + '.jpg'; }
        });
      }
      return next.then(function () { URL.revokeObjectURL(m.url); out.preview = URL.createObjectURL(out.blob); return out; });
    });
  }
  if (/^image\//.test(file.type)) return imageSize(file).then(function (m) { if (m) { out.w = m.w; out.h = m.h; out.preview = m.url; } return out; });
  if (/^video\//.test(file.type)) return videoSize(file).then(function (m) { if (m) { out.w = m.w; out.h = m.h; } return out; });
  return Promise.resolve(out);
}
function upload(a) {
  var xhr = new XMLHttpRequest(); a.xhr = xhr;
  xhr.open('POST', '/api/files');
  xhr.setRequestHeader('x-board-ui', '1');
  xhr.setRequestHeader('x-file-name', encodeURIComponent(a.name));
  if (a.w) xhr.setRequestHeader('x-file-width', String(a.w));
  if (a.h) xhr.setRequestHeader('x-file-height', String(a.h));
  xhr.setRequestHeader('content-type', a.blob.type || 'application/octet-stream');
  var last = 0;
  xhr.upload.onprogress = function (e) { if (e.lengthComputable) { a.pct = e.loaded / e.total * 100; if (Date.now() - last > 150) { last = Date.now(); renderAttachments(); } } };
  xhr.onload = function () {
    var data = {}; try { data = JSON.parse(xhr.responseText); } catch (e) {}
    if (xhr.status === 401) { showLogin(); return; }
    if (xhr.status >= 200 && xhr.status < 300 && data.file) { a.id = data.file.id; a.size = data.file.size; }
    else a.error = data.error || '貼れなかったよ';
    renderAttachments();
  };
  xhr.onerror = function () { a.error = 'つながらなくて貼れなかったよ'; renderAttachments(); };
  xhr.send(a.blob);
}
function addFiles(list) {
  if (!CFG.files || !S.viewer) return Promise.resolve();
  var files = Array.prototype.slice.call(list);
  var chain = Promise.resolve();
  files.forEach(function (file) {
    chain = chain.then(function () {
      if (attachments.length >= CFG.filesPerPost) { toast('添付は1つの投稿に ' + CFG.filesPerPost + ' つまでだよ', true); return; }
      var a = { name: file.name || 'file', size: file.size, pct: 0 };
      attachments.push(a); renderAttachments();
      return prepare(file).then(function (prep) {
        Object.assign(a, prep, { size: prep.blob.size });
        if (prep.blob.size > CFG.fileMax) { a.error = sizeText(CFG.fileMax) + ' を超えてるよ（' + sizeText(prep.blob.size) + '）'; renderAttachments(); return; }
        renderAttachments(); upload(a);
      });
    });
  });
  return chain;
}
attachBtn.addEventListener('click', function () { attachInput.click(); });
attachInput.addEventListener('change', function () { addFiles(attachInput.files); attachInput.value = ''; });
bodyEl.addEventListener('paste', function (e) {
  var files = e.clipboardData && e.clipboardData.files;
  if (CFG.files && files && files.length) { e.preventDefault(); addFiles(files); }
});
var dragDepth = 0;
function hasFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types, 'Files') >= 0; }
document.addEventListener('dragenter', function (e) { if (!CFG.files || !S.viewer || !hasFiles(e)) return; dragDepth++; composer.classList.add('drop'); });
document.addEventListener('dragleave', function (e) { if (!hasFiles(e)) return; dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) composer.classList.remove('drop'); });
document.addEventListener('dragover', function (e) { if (CFG.files && S.viewer && hasFiles(e)) e.preventDefault(); });
document.addEventListener('drop', function (e) {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; composer.classList.remove('drop');
  if (CFG.files && S.viewer) {
    if (!roomVisible()) goTo('lobby');
    addFiles(e.dataTransfer.files);
  }
});
attachBtn.hidden = !CFG.files;

/* ── 添付をひらく（写真・動画は大きく。ほかは保存） ── */
function findFile(id) {
  for (var i = 0; i < S.posts.length; i++) { var fs = S.posts[i].files || []; for (var j = 0; j < fs.length; j++) if (fs[j].id === id) return fs[j]; }
  return null;
}
function openViewer(id) {
  var f = findFile(id);
  if (!f) return;
  $('viewer-name').textContent = f.filename + '（' + sizeText(f.size) + '）';
  $('viewer-box').innerHTML = f.kind === 'video'
    ? '<video src="' + esc(f.url) + '" controls autoplay playsinline aria-label="動画：' + esc(f.filename) + '"></video>'
    : '<img src="' + esc(f.url) + '" alt="' + esc(f.filename) + '">';
  $('viewer-open').href = f.url;
  $('viewer').showModal();
}
$('viewer').addEventListener('close', function () { $('viewer-box').innerHTML = ''; });


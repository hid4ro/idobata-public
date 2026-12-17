// v13.5 typing and border checks for both v15 logins. Run via node tests/integration.mjs typing.
const { chromium, devices } = require('playwright');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { join } = require('node:path');
const base = 'http://127.0.0.1:' + (process.env.PORT || 8950);
const key = JSON.parse(process.env.FIXTURE_KEYS).BOARD_KEY;
const out = process.argv[2] || join(__dirname, 'typing');
const draft = '夕焼けの写真、見たよ。\n川に映る雲がきれいだね。\n明日も晴れそうだから、\n一緒に散歩しよう。';
const frame = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

async function publicMember() {
  const name = 'みどり', passphrase = randomBytes(20).toString('hex');
  const invite = await fetch(base + '/api/invites', {
    method:'POST', headers:{'content-type':'application/json','x-board-key':key},
    body:JSON.stringify({name, family:false})
  });
  assert.equal(invite.status, 201);
  const {code} = await invite.json();
  const joined = await fetch(base + '/api/join', {
    method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify({code, passphrase})
  });
  assert.equal(joined.status, 201);
  return {skin:'public', name, passphrase, viewer:(await joined.json()).member.key_id};
}

async function room(page, theme, height, user) {
  await page.goto(base + '/?tod=' + theme);
  await page.waitForSelector('#slips .slip');
  await page.evaluate(() => goTo('lobby', { noFocus: true }));
  await page.waitForFunction(() => !loading && S.view === 'lobby' && S.postsKey === 'lobby' && document.querySelector('#m23'));
  assert.deepEqual(await page.evaluate(() => [S.viewer, S.pub, document.documentElement.classList.contains('pub')]),
    [user.viewer, user.skin === 'public', user.skin === 'public']);
  await page.evaluate(async height => {
    await document.fonts.ready;
    const latest = S.posts.at(-1);
    const previous = S.posts.at(-2);
    Object.assign(previous, { id: 906, body: '今日の夕焼け、見た？' });
    Object.assign(latest, { id: 907, reply_to_id: 906, body:
      'さっき、川沿いを散歩してきたよ。橋の上から見た夕焼けがとてもきれいで、しばらく立ち止まって眺めてた。\n' +
      '最初は薄い桃色だった雲が、日が沈むころにはオレンジ色に変わって、川の水まで空と同じ色になっていたよ。\n' +
      '帰り道に一枚写真を撮ったから、今度みんなにも見せたいな。明日もこんな空が見られるといいね。' });
    renderFeed({});
    document.querySelector('#m907 [data-reply]').click();
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: height });
    visualViewport.dispatchEvent(new Event('resize'));
    window.eventsSeen = {};
    for (const name of ['compositionstart','compositionupdate','compositionend','input']) {
      bodyEl.addEventListener(name, () => eventsSeen[name] = (eventsSeen[name] || 0) + 1);
    }
  }, height);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.waitForTimeout(800);
  assert(await page.evaluate(theme => document.documentElement.dataset.time === theme &&
    document.documentElement.classList.contains('kbopen') && document.activeElement === bodyEl &&
    S.replyTo === 907 && $('m907').offsetHeight > feed.clientHeight, theme));
}

async function measure(page, cdp) {
  const box = await page.evaluate(() => {
    const r = bodyEl.getBoundingClientRect(), field = bodyEl.parentElement;
    const f = field.getBoundingClientRect(), c = getComputedStyle(bodyEl), style = getComputedStyle(field);
    const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
    return { top: r.top + parseFloat(c.borderTopWidth) + parseFloat(c.paddingTop),
      bottom: r.bottom - parseFloat(c.borderBottomWidth) - parseFloat(c.paddingBottom),
      line: parseFloat(c.lineHeight), sizing: c.boxSizing, overflow: c.overflowY,
      edges: [f.top + parseFloat(style.borderTopWidth), f.bottom - parseFloat(style.borderBottomWidth)],
      gaps: [f.top - $('opts-btn').getBoundingClientRect().bottom, visualViewport.height - f.bottom,
        f.left - $('attach').getBoundingClientRect().right, sendBtn.getBoundingClientRect().left - f.right],
      ring, targets: [bodyEl, $('attach'), sendBtn].map(e => Math.min(e.offsetWidth,e.offsetHeight)),
      scroll: bodyEl.scrollTop, client: bodyEl.clientHeight, full: bodyEl.scrollHeight };
  });
  // Select the native editing root through CDP to measure rendered text, including scrolling.
  const {root} = await cdp.send('DOM.getDocument', {depth:0});
  const {nodeId} = await cdp.send('DOM.querySelector', {nodeId:root.nodeId,selector:'#body'});
  const {node} = await cdp.send('DOM.describeNode', {nodeId, depth:3, pierce:true});
  const editor = node.shadowRoots[0].children.find(n => n.nodeName === 'DIV' && !n.attributes.includes('placeholder'));
  const {object} = await cdp.send('DOM.resolveNode', {backendNodeId:editor.backendNodeId});
  const {result} = await cdp.send('Runtime.callFunctionOn', {objectId:object.objectId,returnByValue:true,
    functionDeclaration:`function() {
      const range = document.createRange();
      range.selectNodeContents(this);
      return [...range.getClientRects()].filter(r => r.width > 0).map(r => [r.top,r.bottom,r.left,r.right]);
    }`});
  await cdp.send('Runtime.releaseObject', {objectId:object.objectId});
  return {...box,lines:result.value};
}

function checkBox(box, overflow) {
  const {top,bottom,edges,line,lines,scroll,client,full} = box;
  assert.equal(box.sizing, 'border-box');
  assert.equal(box.overflow, 'auto');
  assert(box.ring > 0 && box.gaps.every(gap => gap >= box.ring), 'focus ring clearance');
  assert(box.targets.every(size => size >= 44), 'small target');
  assert(top - edges[0] >= 8 && edges[1] - bottom >= 8);
  assert(Math.abs(bottom - top - 4 * line) <= 1);
  if (overflow) {
    assert(full > client && scroll > 0 && Math.abs(full - client - scroll) <= 1);
  } else {
    assert.equal(scroll, 0);
    assert.equal(full, client);
  }
  const visible = lines.filter(([a,b]) => b > top && a < bottom);
  assert.equal(visible.length, 4);
  visible.forEach(([a,b],i) => {
    assert(a >= top && b <= bottom, 'line outside scroll area');
    assert(Math.abs(a - visible[0][0] - i * line) <= 1);
  });
}

// Drive Chrome's own composition events and commit each phrase with insertText.
async function type30(page, cdp, pinned) {
  await page.evaluate(pinned => {
    feed.scrollTop = feed.scrollHeight - feed.clientHeight - (pinned ? 0 : 36);
    window.eventsSeen = {};
    window.samples = [];
    window.sample = () => samples.push([feed.scrollTop, feed.clientHeight, feed.scrollHeight, $('m907').getBoundingClientRect().top]);
    sample();
    feed.addEventListener('scroll', sample);
  }, pinned);
  for (let i = 0; i < 30; i++) {
    const text = 'あしたは'.slice(0, i % 5 + 1);
    if (i % 5 === 4) await cdp.send('Input.insertText', {text:'明日は'});
    else await cdp.send('Input.imeSetComposition', {text, selectionStart:text.length, selectionEnd:text.length});
    await page.evaluate(async pinned => {
      if (pinned) visualViewport.dispatchEvent(new Event('resize'));
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      sample();
    }, pinned);
  }
  await frame(page);
  return page.evaluate(() => {
    feed.removeEventListener('scroll',sample);
    sample();
    const range = col => Math.max(...samples.map(s=>s[col])) - Math.min(...samples.map(s=>s[col]));
    return { delta:range(0), postDelta:range(3), start:samples[0][0], end:samples.at(-1)[0],
      events:{...eventsSeen}, composing, reply:S.replyTo, heights:[...new Set(samples.map(s=>s[1]))] };
  });
}

// Flick updates can precede the value change. Include updates without input,
// normal line breaks and commits while the field grows from one to four rows.
async function growingDraft(page) {
  await page.fill('#body','');
  await frame(page);
  const trace = await page.evaluate(async () => {
    feed.scrollTop = feed.scrollHeight - feed.clientHeight - 12;
    const trace = [[feed.scrollTop, bodyEl.clientHeight]];
    const compose = (name, data) => bodyEl.dispatchEvent(new CompositionEvent(name,{data,bubbles:true}));
    for (let i=0; i<30; i++) {
      const ch = i%8 === 7 ? '\n' : 'あいうえおかき'[i%8];
      if (i%8 === 0) compose('compositionstart','');
      if (ch !== '\n') compose('compositionupdate',ch);
      bodyEl.setRangeText(ch, bodyEl.value.length, bodyEl.value.length, 'end');
      if (ch === '\n' || i%2) bodyEl.dispatchEvent(new InputEvent('input',{bubbles:true,data:ch,isComposing:ch !== '\n'}));
      if (i%8 === 6 || i === 29) compose('compositionend',ch);
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      trace.push([feed.scrollTop,bodyEl.clientHeight]);
    }
    return trace;
  });
  assert(trace.every(([top]) => Math.abs(top-trace[0][0]) <= 1), JSON.stringify(trace));
  assert.deepEqual([...new Set(trace.map(s=>s[1]))],[26,52,78,104]);
}

async function growth(page, pinned) {
  await page.fill('#body','');
  await frame(page);
  const trace = await page.evaluate(async pinned => {
    const states = [];
    feed.scrollTop = feed.scrollHeight - feed.clientHeight - (pinned ? 0 : 36);
    const record = () => states.push([feed.scrollTop,feed.scrollHeight-feed.clientHeight-feed.scrollTop,bodyEl.clientHeight]);
    record();
    for (const n of [2,3,4,5,6,4,3,2,1]) {
      bodyEl.value = Array(n).fill('かな').join('\n');
      bodyEl.dispatchEvent(new InputEvent('input', {bubbles:true,inputType:'insertText'}));
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      record();
    }
    return states;
  },pinned);
  assert.deepEqual(trace.map(s=>s[2]),[26,52,78,104,104,104,104,78,52,26]);
  assert(trace.every(([top,bottom]) => pinned ? Math.abs(bottom)<=1 : Math.abs(top-trace[0][0])<=1), JSON.stringify(trace));
}

async function run(browser, user) {
  const page = await browser.newPage({...devices['Pixel 7'], deviceScaleFactor:2, reducedMotion:'no-preference', timezoneId:'Asia/Tokyo'});
  try {
    const cdp = await page.context().newCDPSession(page);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(base);
    await page.fill('#login-name', user.name);
    await page.fill('#key', user.passphrase);
    await Promise.all([page.waitForNavigation(), page.click('#key-form button[type=submit]')]);
    await page.waitForSelector('#slips .slip');
    for (const [width,height,visible] of [[390,844,486],[412,915,524]]) {
      await page.setViewportSize({width,height});
      for (const theme of ['evening','night','morning','day']) {
        await room(page, theme, visible, user);
        await page.fill('#body', draft);
        await frame(page);
        const box = await measure(page, cdp);
        if (width === 390 && ['evening','night'].includes(theme)) {
          await page.screenshot({path:join(out, user.skin+'-composer-'+theme+'.png'), caret:'hide', clip:{x:0,y:0,width,height:visible}});
        }
        const away = await type30(page, cdp, false);
        console.log(width,theme,JSON.stringify({away,box}));
        checkBox(box, false);
        const overflow = await measure(page, cdp);
        checkBox(overflow, true);
        await page.fill('#body',draft);
        await frame(page);
        const pinned = await type30(page, cdp, true);
        console.log(width,theme,JSON.stringify({pinned,overflow}));
        for (const run of [away,pinned]) {
          assert(run.delta <= 1 && run.postDelta <= 1 && run.heights.length === 1);
          assert(run.events.compositionstart >= 6 && run.events.compositionupdate >= 24 && run.events.compositionend >= 6);
          assert(!run.composing && run.reply === 907);
        }
        await growingDraft(page);
        await growth(page,false);
        await growth(page,true);
        await page.evaluate(() => setReply(null));
        await growth(page,false);
        await growth(page,true);
        console.log('PASS',user.skin,width,height,theme);
      }
    }
    assert.deepEqual(errors, []);
  } finally { await page.context().close(); }
}

(async () => {
  fs.mkdirSync(out, {recursive:true});
  const browser = await chromium.launch();
  try {
    await run(browser, {skin:'private', name:'オーナー', passphrase:key, viewer:'boardowner'});
    await run(browser, await publicMember());
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });

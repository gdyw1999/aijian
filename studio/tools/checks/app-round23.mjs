// 真实窗口：静音段波形变灰、帮助搜索过滤、替换记住上次输入、已出片定位成片
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: `http://127.0.0.1:7717/?bench=1&t=${Date.now()}#timeline/p-splittest` });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(2200);

  // 1) 静音段：把一条音频静音，看波形颜色
  const colorBefore = await evaluate(`(() => {
    const c = document.querySelector('#tlMinimap .tl-mini-wave');
    if (!c) return null;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let green = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 1] > d[i] + 30 && d[i + 3] > 20) green += 1;
    return { green, w: c.width };
  })()`);
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const a = p.tracks.find((t) => t.kind === 'audio');
    if (a?.clips?.length) a.clips[0].muted = true;
    window.__aiJian.renderAll();
  })()`);
  await sleep(800);
  const colorAfter = await evaluate(`(() => {
    const c = document.querySelector('#tlMinimap .tl-mini-wave');
    if (!c) return null;
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
    let green = 0;
    let grey = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] < 20) continue;
      if (d[i + 1] > d[i] + 30) green += 1;
      else if (Math.abs(d[i] - 140) < 30 && Math.abs(d[i + 1] - 140) < 30) grey += 1;
    }
    return { green, grey };
  })()`);

  // 2) 帮助搜索
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await sleep(500);
  const helpOpen = await evaluate(`document.querySelector('#helpDialog')?.open === true`);
  await evaluate(`(() => {
    const s = document.querySelector('#helpSearch');
    s.value = '标记';
    s.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  })()`);
  await sleep(400);
  const filtered = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('#helpDialog .help-sec div')];
    return { total: rows.length, visible: rows.filter((r) => !r.hidden).length, visibleText: rows.filter((r) => !r.hidden).map((r) => r.textContent.trim().slice(0, 20)), sectionsHidden: [...document.querySelectorAll('#helpDialog .help-sec')].filter((s) => s.hidden).length };
  })()`);
  await evaluate(`document.querySelector('#helpDialog')?.close(); true`);
  await sleep(300);

  // 3) 替换记住上次输入
  await evaluate(`localStorage.removeItem('aijian.subsFind'); localStorage.removeItem('aijian.subsWith'); true`);
  await evaluate(`(() => {
    const r = document.querySelector('#tlRuler');
    const b = r.getBoundingClientRect();
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 300, clientY: b.top + 12, button: 2 }));
    [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes('字幕查找替换')).click();
    return true;
  })()`);
  await sleep(500);
  await evaluate(`(() => {
    const d = document.querySelector('#askDialog');
    const byName = (n) => d.querySelector(\`#askFields [data-name="\${n}"]\`);
    const f = byName('find'); f.value = '模板'; f.dispatchEvent(new Event('input', { bubbles: true }));
    const w = byName('with'); w.value = '模版'; w.dispatchEvent(new Event('input', { bubbles: true }));
    d.querySelector('#askOk').click();
    return true;
  })()`);
  await sleep(700);
  // 预览确认框 → 点替换
  const confirmInfo = await evaluate(`(() => { const d = document.querySelector('#askDialog[open]'); if (!d) return null; return { title: d.querySelector('#askTitle')?.textContent, msg: d.querySelector('#askMessage')?.textContent.slice(0, 60) }; })()`);
  const okBtn = await evaluate(`(() => { const b = document.querySelector('#askDialog[open] #askOk'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  if (okBtn) {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: okBtn.x, y: okBtn.y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: okBtn.x, y: okBtn.y, button: 'left', clickCount: 1 });
    await sleep(700);
  }
  const stored = await evaluate(`({ find: localStorage.getItem('aijian.subsFind'), with: localStorage.getItem('aijian.subsWith') })`);
  // 再打开一次看是否预填
  await evaluate(`(() => {
    const r = document.querySelector('#tlRuler');
    const b = r.getBoundingClientRect();
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 300, clientY: b.top + 12, button: 2 }));
    [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes('字幕查找替换')).click();
    return true;
  })()`);
  await sleep(500);
  const prefilled = await evaluate(`(() => {
    const d = document.querySelector('#askDialog[open]');
    if (!d) return null;
    const byName = (n) => d.querySelector(\`#askFields [data-name="\${n}"]\`);
    return { find: byName('find')?.value, with: byName('with')?.value };
  })()`);
  await evaluate(`document.querySelector('#askDialog[open]')?.close(); true`);
  await sleep(200);

  // 4) 已出片标记带 jobId → ↗ 走 id 定位
  const marker = await evaluate(`(() => {
    window.__aiJian.markExported('job-test-1');
    const p = window.__aiJian.state.project;
    const m = (p.markers ?? []).find((x) => String(x.label).startsWith('已出片'));
    return { label: m?.label, jobId: m?.jobId };
  })()`);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click(); true`);
  await sleep(500);
  const openBtn = await evaluate(`(() => { const b = document.querySelector('#tlMarkerList .mk-open'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), title: b.title }; })()`);
  let flashAfter = null;
  if (openBtn) {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: openBtn.x, y: openBtn.y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: openBtn.x, y: openBtn.y, button: 'left', clickCount: 1 });
    await sleep(900);
    flashAfter = await evaluate(`document.querySelector('#tlTip')?.textContent ?? ''`);
  }
  return { colorBefore, colorAfter, helpOpen, filtered, confirmInfo, stored, prefilled, marker, openBtn, flashAfter };
}

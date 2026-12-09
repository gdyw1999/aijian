// 真实窗口：帮助面板可点、替换前预览、迷你条音频波形、已出片标记打开成片
export default async function driver(session, { evaluate, sleep }) {
  const url = `http://127.0.0.1:7717/?bench=1&t=${Date.now()}#timeline/p-splittest`;
  await session.send('Page.navigate', { url });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(2000);
  const click = async (x, y) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };

  // 1) 迷你条音轨波形
  const wave = await evaluate(`(() => {
    const c = document.querySelector('#tlMinimap .tl-mini-wave');
    if (!c) return null;
    const ctx = c.getContext('2d');
    const data = ctx.getImageData(0, 0, c.width, c.height).data;
    let painted = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i] > 10) painted += 1;
    return { w: c.width, h: c.height, painted, box: Math.round(c.getBoundingClientRect().width) };
  })()`);

  // 2) 帮助面板可点：打开 → 点「适配窗口」那行
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await sleep(500);
  const zoomBefore = await evaluate(`Math.round(window.__aiJian.state.zoom)`);
  const fitRow = await evaluate(`(() => { const el = document.querySelector('#helpDialog [data-act="fit"]'); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: el.textContent.trim() }; })()`);
  if (fitRow) await click(fitRow.x, fitRow.y);
  await sleep(600);
  const zoomAfter = await evaluate(`Math.round(window.__aiJian.state.zoom)`);
  // 关掉面板
  await evaluate(`document.querySelector('#helpDialog')?.close(); true`);
  await sleep(300);
  // 确认面板能关
  const helpClosed = await evaluate(`document.querySelector('#helpDialog')?.open === false`);

  // 3) 替换预览：先看确认框里的命中数
  const before = await evaluate(`(() => { const p = window.__aiJian.state.project; const c = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips); return c.filter((x) => String(x.text ?? '').includes('motion')).length; })()`);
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
    const f = byName('find'); f.value = 'motion'; f.dispatchEvent(new Event('input', { bubbles: true }));
    const w = byName('with'); w.value = 'Motion'; w.dispatchEvent(new Event('input', { bubbles: true }));
    d.querySelector('#askOk').click();
    return true;
  })()`);
  await sleep(700);
  const preview = await evaluate(`(() => {
    const d = document.querySelector('#askDialog');
    if (!d?.open) return null;
    return { title: d.querySelector('#askTitle')?.textContent, msg: d.querySelector('#askMessage')?.textContent, buttons: [...d.querySelectorAll('button')].map((b) => b.textContent) };
  })()`);
  // 点取消 → 不应有任何改动
  const cancel = await evaluate(`(() => { const d = document.querySelector('#askDialog[open]'); if (!d) return null; const b = d.querySelector('#askCancel'); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  if (cancel) await click(cancel.x, cancel.y);
  await sleep(500);
  const afterCancel = await evaluate(`(() => { const p = window.__aiJian.state.project; const c = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips); return { lower: c.filter((x) => String(x.text ?? '').includes('motion')).length, upper: c.filter((x) => String(x.text ?? '').includes('Motion')).length }; })()`);

  // 4) 已出片标记：打开成片按钮
  const markerInfo = await evaluate(`(() => {
    window.__aiJian.markExported();
    const rows = [...document.querySelectorAll('#tlMarkerList .mk-row')];
    const last = rows[rows.length - 1];
    if (!last) return null;
    const open = last.querySelector('.mk-open');
    const r = open?.getBoundingClientRect();
    return { rows: rows.length, label: last.querySelector('.mk-time')?.textContent, hasOpen: Boolean(open), box: r ? { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) } : null };
  })()`);
  return { wave, help: { zoomBefore, fitRow: fitRow?.text, zoomAfter, helpClosed }, before, preview, afterCancel, markerInfo };
}

// 真实窗口：迷你条 Alt 拖播放头、正则替换、导出后片尾标记、? 快捷键面板
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: 'http://127.0.0.1:7717/?bench=1#timeline/p-splittest' });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(1600);

  // 1) 迷你条 Alt 拖动 = 拖播放头（缩放不变）
  const mini = await evaluate(`(() => { const b = document.querySelector('#tlMinimap'); const r = b.getBoundingClientRect(); return { x: Math.round(r.x), y: Math.round(r.y + 8), w: Math.round(r.width) }; })()`);
  const zoom0 = await evaluate(`Math.round(window.__aiJian.state.zoom)`);
  const ax = mini.x + Math.round(mini.w * 0.3);
  const bx = mini.x + Math.round(mini.w * 0.6);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: ax, y: mini.y, button: 'left', clickCount: 1, modifiers: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: Math.round((ax + bx) / 2), y: mini.y, button: 'left', modifiers: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: bx, y: mini.y, button: 'left', modifiers: 1 });
  await sleep(300);
  const altDrag = await evaluate(`({ time: Math.round(window.__aiJian.state.time * 10) / 10, zoom: Math.round(window.__aiJian.state.zoom), dur: Math.round(window.__aiJian.state.project.duration * 10) / 10 })`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: bx, y: mini.y, button: 'left', clickCount: 1, modifiers: 1 });
  await sleep(200);

  // 2) 正则替换：把「第X秒」这类数字换成 #
  const before = await evaluate(`(() => { const p = window.__aiJian.state.project; const c = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips); return { count: c.length, first: String(c[0].text ?? '').slice(0, 20) }; })()`);
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips)[0].text = '测试123abc456';
    window.__aiJian.renderAll();
    const r = document.querySelector('#tlRuler');
    const b = r.getBoundingClientRect();
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 300, clientY: b.top + 12, button: 2 }));
    [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes('字幕查找替换')).click();
    return true;
  })()`);
  await sleep(500);
  const fields = await evaluate(`(() => { const d = document.querySelector('#askDialog'); if (!d?.open) return null; return { names: [...d.querySelectorAll('#askFields [data-name]')].map((e) => e.dataset.name) }; })()`);
  await evaluate(`(() => {
    const d = document.querySelector('#askDialog');
    const byName = (n) => d.querySelector(\`#askFields [data-name="\${n}"]\`);
    const find = byName('find'); find.value = '\\\\d+'; find.dispatchEvent(new Event('input', { bubbles: true }));
    const withIn = byName('with'); withIn.value = 'N'; withIn.dispatchEvent(new Event('input', { bubbles: true }));
    const re = byName('regex'); re.checked = true; re.dispatchEvent(new Event('change', { bubbles: true }));
    d.querySelector('#askOk').click();
    return true;
  })()`);
  await sleep(700);
  const afterReplace = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const c = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips);
    return { first: String(c[0].text ?? ''), hasDigits: c.filter((x) => /\\d/.test(String(x.text ?? ''))).length };
  })()`);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
  await sleep(400);

  // 3) 导出完成 → 片尾标记（直接调函数，避免真跑一次导出）
  const marker = await evaluate(`(() => {
    window.markExported?.();
    const p = window.__aiJian.state.project;
    const m = (p.markers ?? []).filter((x) => String(x.label).startsWith('已出片'));
    return { count: m.length, t: m[0]?.t, label: m[0]?.label, dur: Math.round(p.duration * 10) / 10, ticks: document.querySelectorAll('.tl-marker').length };
  })()`);

  // 4) ? 打开快捷键面板
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await sleep(500);
  const help = await evaluate(`(() => {
    const d = document.querySelector('#helpDialog');
    if (!d) return null;
    return { open: d.open, sections: [...d.querySelectorAll('.help-sec b')].map((b) => b.textContent), rows: d.querySelectorAll('.help-sec div').length, kbd: d.querySelectorAll('kbd').length, box: (() => { const r = d.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })() };
  })()`);
  await evaluate(`document.querySelector('#helpDialog')?.close(); true`);
  return { mini, zoom0, altDrag, before, fields, afterReplace, marker, help };
}

// 真实窗口：撤销上次替换、橙段恢复音量、帮助最常用、导出标记高亮
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: `http://127.0.0.1:7717/?bench=1&t=${Date.now()}#timeline/p-splittest` });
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
  const centerOf = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width) }; })()`);

  // 1) 替换 → 撤销上次替换
  await evaluate(`localStorage.setItem('aijian.subsFind',''); localStorage.setItem('aijian.subsWith',''); true`);
  await evaluate(`(() => {
    const r = document.querySelector('#tlRuler');
    const b = r.getBoundingClientRect();
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 300, clientY: b.top + 12, button: 2 }));
    [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes('字幕查找替换')).click();
    return true;
  })()`);
  await sleep(600);
  const undoHiddenBefore = await evaluate(`document.querySelector('#srUndo')?.hidden`);
  await evaluate(`(() => { const f = document.querySelector('#srFind'); f.value = '模板'; f.dispatchEvent(new Event('input', { bubbles: true })); const w = document.querySelector('#srWith'); w.value = '版'; w.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(300);
  const apply = await centerOf('#srApply');
  await click(apply.x, apply.y);
  await sleep(800);
  const afterApply = await evaluate(`(() => {
    const clips = window.__aiJian.state.project.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips);
    return { changed: clips.filter((c) => String(c.text).includes('版') && !String(c.text).includes('模板')).length, tip: document.querySelector('#tlTip')?.textContent ?? '' };
  })()`);
  // 再打开对话框 → 撤销按钮应可见
  await evaluate(`(() => {
    const r = document.querySelector('#tlRuler');
    const b = r.getBoundingClientRect();
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 300, clientY: b.top + 12, button: 2 }));
    [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes('字幕查找替换')).click();
    return true;
  })()`);
  await sleep(600);
  const undoBtn = await evaluate(`(() => { const b = document.querySelector('#srUndo'); if (!b || b.hidden) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: b.textContent }; })()`);
  let afterUndo = null;
  if (undoBtn) {
    await click(undoBtn.x, undoBtn.y);
    await sleep(700);
    afterUndo = await evaluate(`(() => {
      const clips = window.__aiJian.state.project.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips);
      return { withTemplate: clips.filter((c) => String(c.text).includes('模板')).length, undoHidden: document.querySelector('#srUndo')?.hidden, tip: document.querySelector('#tlTip')?.textContent ?? '' };
    })()`);
  }
  await evaluate(`document.querySelector('#subsReplaceDialog')?.close(); true`);

  // 2) 迷你条点橙色（低音量）音频段 → 音量恢复
  const orange = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const a = p.tracks.find((t) => t.kind === 'audio' && (t.clips ?? []).length);
    const c = a.clips[0];
    c.volume = 0.2;
    delete c.muted;
    window.__aiJian.renderAll();
    const bar = document.querySelector('#tlMinimap').getBoundingClientRect();
    const frac = (c.start + c.duration / 2) / p.duration;
    return { x: Math.round(bar.x + bar.width * frac), y: Math.round(bar.y + 8), label: c.label, volume: c.volume };
  })()`);
  await sleep(800);
  await click(orange.x, orange.y);
  await sleep(700);
  const afterOrange = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const a = p.tracks.find((t) => t.kind === 'audio');
    return { volumes: [...new Set(a.clips.map((c) => c.volume ?? 1))], tip: document.querySelector('#tlTip')?.textContent ?? '' };
  })()`);

  // 3) 帮助面板：最常用
  await evaluate(`localStorage.removeItem('aijian.actCounts'); localStorage.removeItem('aijian.recentActs'); true`);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await sleep(500);
  const freqEmpty = await evaluate(`document.querySelector('#helpFrequent')?.hidden`);
  const row = await centerOf('#helpDialog [data-act="fit"]');
  await click(row.x, row.y);
  await sleep(400);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await sleep(500);
  const freq = await evaluate(`(() => { const b = document.querySelector('#helpFrequent'); return { hidden: b.hidden, chips: [...b.querySelectorAll('.help-freq-chip')].map((c) => c.textContent) }; })()`);
  await evaluate(`document.querySelector('#helpDialog')?.close(); true`);

  // 4) 导出标记高亮
  const marker = await evaluate(`(() => {
    window.__aiJian.markExported('job-hl');
    return { rows: document.querySelectorAll('#tlMarkerList .mk-row').length };
  })()`);
  await sleep(600);
  const highlighted = await evaluate(`(() => {
    const row = document.querySelector('#tlMarkerList .mk-row.mk-just');
    return { has: Boolean(row), text: row?.querySelector('.mk-time')?.textContent ?? null, rows: document.querySelectorAll('#tlMarkerList .mk-row').length };
  })()`);
  return { undoHiddenBefore, afterApply, undoBtn: undoBtn?.text, afterUndo, orange, afterOrange, freqEmpty, freq, marker, highlighted };
}

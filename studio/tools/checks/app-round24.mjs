// 真实窗口：点灰色波形取消静音、帮助「最近用过」、替换预设词组、导出后跳片尾标记
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: `http://127.0.0.1:7717/?bench=1&t=${Date.now()}#timeline/p-splittest` });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(2200);
  const click = async (x, y) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };

  // 1) 静音一条音频 → 在迷你条上点它的位置（灰色）→ 应该取消静音
  const setup = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const a = p.tracks.find((t) => t.kind === 'audio' && (t.clips ?? []).length);
    const c = a.clips[0];
    c.muted = true;
    window.__aiJian.renderAll();
    const bar = document.querySelector('#tlMinimap').getBoundingClientRect();
    const frac = (c.start + c.duration / 2) / p.duration;
    return { muted: Boolean(c.muted), label: c.label, x: Math.round(bar.x + bar.width * frac), y: Math.round(bar.y + 8), trackId: a.id, clipId: c.id };
  })()`);
  await sleep(600);
  await click(setup.x, setup.y);
  await sleep(700);
  const afterClick = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const c = p.tracks.find((t) => t.id === ${JSON.stringify(setup.trackId)}).clips.find((x) => x.id === ${JSON.stringify(setup.clipId)});
    return { muted: Boolean(c.muted), tip: document.querySelector('#tlTip')?.textContent ?? '' };
  })()`);

  // 2) 帮助面板：最近用过
  await evaluate(`localStorage.removeItem('aijian.recentActs'); true`);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: '?', code: 'Slash', windowsVirtualKeyCode: 191, modifiers: 8 });
  await sleep(500);
  const emptyRecent = await evaluate(`(() => { const b = document.querySelector('#helpRecent'); return { hidden: b?.hidden, chips: b?.querySelectorAll('.help-recent-chip').length ?? 0 }; })()`);
  const row = await evaluate(`(() => { const el = document.querySelector('#helpDialog [data-act="marker"]'); const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), text: el.textContent.trim() }; })()`);
  await click(row.x, row.y);
  await sleep(600);
  const afterUse = await evaluate(`(() => { const b = document.querySelector('#helpRecent'); return { hidden: b.hidden, chips: [...b.querySelectorAll('.help-recent-chip')].map((c) => c.textContent) }; })()`);
  await evaluate(`document.querySelector('#helpDialog')?.close(); true`);
  await sleep(300);

  // 3) 替换：存预设再选预设
  await evaluate(`localStorage.removeItem('aijian.subsPresets'); true`);
  const openDlg = () => evaluate(`(() => {
    const r = document.querySelector('#tlRuler');
    const b = r.getBoundingClientRect();
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 300, clientY: b.top + 12, button: 2 }));
    [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes('字幕查找替换')).click();
    return true;
  })()`);
  await openDlg();
  await sleep(500);
  const fields1 = await evaluate(`(() => { const d = document.querySelector('#askDialog'); return [...d.querySelectorAll('#askFields [data-name]')].map((e) => e.dataset.name); })()`);
  await evaluate(`(() => {
    const d = document.querySelector('#askDialog');
    const byName = (n) => d.querySelector(\`#askFields [data-name="\${n}"]\`);
    const f = byName('find'); f.value = '模板'; f.dispatchEvent(new Event('input', { bubbles: true }));
    const w = byName('with'); w.value = '模版'; w.dispatchEvent(new Event('input', { bubbles: true }));
    const save = byName('savePreset'); save.checked = true; save.dispatchEvent(new Event('change', { bubbles: true }));
    d.querySelector('#askOk').click();
    return true;
  })()`);
  await sleep(700);
  // 确认框点「替换」
  await evaluate(`document.querySelector('#askDialog[open] #askOk')?.click(); true`);
  await sleep(800);
  const presets = await evaluate(`JSON.parse(localStorage.getItem('aijian.subsPresets') ?? '[]')`);
  // 再打开：选预设 0，把手填内容清空
  await openDlg();
  await sleep(500);
  const presetOptions = await evaluate(`(() => {
    const d = document.querySelector('#askDialog');
    const sel = d.querySelector('#askFields [data-name="preset"]');
    return sel ? [...sel.options].map((o) => o.textContent) : null;
  })()`);
  await evaluate(`(() => {
    const d = document.querySelector('#askDialog');
    const byName = (n) => d.querySelector(\`#askFields [data-name="\${n}"]\`);
    const f = byName('find'); f.value = ''; f.dispatchEvent(new Event('input', { bubbles: true }));
    const sel = byName('preset'); sel.value = '0'; sel.dispatchEvent(new Event('change', { bubbles: true }));
    d.querySelector('#askOk').click();
    return true;
  })()`);
  await sleep(700);
  const previewUse = await evaluate(`(() => { const d = document.querySelector('#askDialog[open]'); return d ? d.querySelector('#askMessage')?.textContent.slice(0, 40) : null; })()`);
  await evaluate(`document.querySelector('#askDialog[open] #askCancel')?.click(); true`);
  await sleep(400);

  // 4) 导出完成 → 播放头跳到片尾标记
  const seek = await evaluate(`(() => {
    window.__aiJian.state.time = 10;
    window.__aiJian.markExported('job-x');
    const p = window.__aiJian.state.project;
    const m = (p.markers ?? []).find((x) => x.jobId === 'job-x');
    return { time: Math.round(window.__aiJian.state.time * 100) / 100, markerT: m?.t, scroll: Math.round(document.querySelector('#tlScroll').scrollLeft) };
  })()`);
  return { setup, afterClick, emptyRecent, afterUse, fields1, presets, presetOptions, previewUse, seek };
}

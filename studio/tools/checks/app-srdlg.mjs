export default async function driver(session, { evaluate, sleep }) {
  const click = async (x, y) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const centerOf = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  await session.send('Page.navigate', { url: `http://127.0.0.1:7717/?bench=1&t=${Date.now()}#timeline/p-splittest` });
  for (let i = 0; i < 60; i += 1) { await sleep(300); const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0); if (n > 0) break; }
  await sleep(1800);
  await evaluate(`localStorage.setItem('aijian.subsPresets', JSON.stringify([{ find: '模板', with: '模版' }])); localStorage.setItem('aijian.subsFind',''); localStorage.setItem('aijian.subsWith',''); true`);
  // 打开对话框
  await evaluate(`(() => {
    const r = document.querySelector('#tlRuler');
    const b = r.getBoundingClientRect();
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 300, clientY: b.top + 12, button: 2 }));
    [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes('字幕查找替换')).click();
    return true;
  })()`);
  await sleep(600);
  const opened = await evaluate(`(() => { const d = document.querySelector('#subsReplaceDialog'); return d ? { open: d.open, preview: d.querySelector('#srPreview')?.textContent, presets: [...d.querySelector('#srPreset').options].map((o) => o.textContent) } : null; })()`);
  // 输入查找词 → 预览实时更新
  await evaluate(`(() => { const f = document.querySelector('#srFind'); f.value = '模板'; f.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(300);
  const livePreview = await evaluate(`document.querySelector('#srPreview')?.textContent`);
  // 选常用词组
  await evaluate(`(() => { const s = document.querySelector('#srPreset'); s.value = '0'; s.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await sleep(300);
  const afterPreset = await evaluate(`({ find: document.querySelector('#srFind').value, withIn: document.querySelector('#srWith').value, preview: document.querySelector('#srPreview').textContent })`);
  // 应用
  const applyBtn = await centerOf('#srApply');
  await click(applyBtn.x, applyBtn.y);
  await sleep(800);
  const applied = await evaluate(`(() => {
    const d = document.querySelector('#subsReplaceDialog');
    const p = window.__aiJian.state.project;
    const clips = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips);
    return { closed: !d.open, changed: clips.filter((c) => String(c.text).includes('模版')).length, tip: document.querySelector('#tlTip')?.textContent ?? '' };
  })()`);
  return { opened, livePreview, afterPreset, applied };
}

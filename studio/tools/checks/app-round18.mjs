// 真实窗口：迷你条密度、Shift 跳到标记并选中、删除并波纹前移、字幕青色主题
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: 'http://127.0.0.1:7717/?bench=1#timeline/p-splittest' });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(1500);
  const click = async (x, y, modifiers = 0) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, modifiers });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, modifiers });
  };
  const key = async (k, code, vk, modifiers = 0) => {
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers });
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
  };

  // 1) 迷你条密度
  const dense = await evaluate(`(() => {
    const bar = document.querySelector('#tlMinimap');
    const segs = bar.querySelectorAll('.tl-mini-dense b');
    const first = segs[0]?.getBoundingClientRect();
    const last = segs[segs.length - 1]?.getBoundingClientRect();
    return { segs: segs.length, barW: Math.round(bar.getBoundingClientRect().width), span: first && last ? [Math.round(first.x - bar.getBoundingClientRect().x), Math.round(last.x - bar.getBoundingClientRect().x)] : null };
  })()`);

  // 2) Shift + ▶：跳到下一个标记并选中那里的片段
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(400);
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const v = p.tracks.find((t) => t.id === 't-v1');
    const clip = [...v.clips].sort((a, b) => a.start - b.start)[1];
    const t = Math.round((clip.start + clip.duration / 2) * 100) / 100;
    p.markers = [{ id: 'm1', t: 3.5, label: 'p1' }, { id: 'm2', t, label: 'p2' }];
    window.__aiJian.state.time = 1;
    window.__aiJian.renderAll();
    return { markerT: t, clipId: clip.id };
  })()`);
  await sleep(400);
  const nextBtn = await evaluate(`(() => { const b = [...document.querySelectorAll('#tlMarkerList .mk-head button')].find((x) => x.textContent === '▶'); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  await click(nextBtn.x, nextBtn.y, 8);   // modifiers 8 = Shift
  await sleep(500);
  const afterShiftNext = await evaluate(`({ time: Math.round(window.__aiJian.state.time * 100) / 100, sel: window.__aiJian.state.selected?.clipId ?? null })`);

  // 3) 删除并波纹前移
  const before = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const v = p.tracks.find((t) => t.id === 't-v1');
    const clips = [...v.clips].sort((a, b) => a.start - b.start);
    const target = clips[2];
    const next = clips[3];
    window.__aiJian.state.selected = { trackId: v.id, clipId: target.id };
    window.__aiJian.renderAll();
    const el = document.querySelector('.tl-clip[data-clip-id="' + target.id + '"]');
    const r = el?.getBoundingClientRect();
    return { id: target.id, count: clips.length, nextStartBefore: Math.round(next.start * 100) / 100, start: Math.round(target.start * 100) / 100, dur: Math.round(target.duration * 100) / 100, x: r ? Math.round(r.x + Math.min(60, r.width / 2)) : null, y: r ? Math.round(r.y + r.height / 2) : null, visible: Boolean(r && r.x > 0 && r.x < innerWidth - 40) };
  })()`);
  let ripple = null;
  if (before.visible) {
    await click(before.x, before.y, 0);
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: before.x, y: before.y, button: 'right', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: before.x, y: before.y, button: 'right', clickCount: 1 });
    await sleep(400);
    const labels = await evaluate(`[...document.querySelectorAll('.tl-menu button')].map((b) => b.textContent)`);
    const btn = await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes('波纹前移')); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    if (btn) {
      await click(btn.x, btn.y, 0);
      await sleep(600);
      ripple = await evaluate(`(() => {
        const p = window.__aiJian.state.project;
        const v = p.tracks.find((t) => t.id === 't-v1');
        const clips = [...v.clips].sort((a, b) => a.start - b.start);
        const after = clips.find((c) => c.start >= ${before.start} - 0.001);
        return { count: clips.length, nextStartAfter: after ? Math.round(after.start * 100) / 100 : null };
      })()`);
      await key('z', 'KeyZ', 90, 2);
      await sleep(400);
    }
    ripple = { ...ripple, labels };
  }
  const restored = await evaluate(`(() => { const v = window.__aiJian.state.project.tracks.find((t) => t.id === 't-v1'); const clips = [...v.clips].sort((a, b) => a.start - b.start); const at = clips.find((c) => Math.abs(c.start - ${before.start}) < 0.02); return { count: clips.length, start: at ? Math.round(at.start * 100) / 100 : null }; })()`);

  // 4) 字幕青色主题
  const theme = await evaluate(`(() => {
    const text = document.querySelector('.tl-clip.text');
    const video = document.querySelector('.tl-clip.video');
    if (!text) return null;
    return { textBg: getComputedStyle(text).backgroundImage.slice(0, 62), textBorder: getComputedStyle(text).borderTopColor, videoBg: video ? getComputedStyle(video).backgroundImage.slice(0, 62) : null };
  })()`);
  await evaluate(`(() => { window.__aiJian.state.project.markers = []; window.__aiJian.renderAll(); return true; })()`);
  return { dense, afterShiftNext, before, ripple, restored, theme };
}

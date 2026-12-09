// 真实窗口：J/K/L 变速、标记列表、适配后居中、贴到上一段结尾
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: 'http://127.0.0.1:7717/?bench=1#timeline/p-aijian-promo' });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(1600);
  const key = async (k, code, vk, modifiers = 0) => {
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers });
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
  };
  const readState = () => evaluate(`({ playing: window.__aiJian.state.playing, time: Math.round(window.__aiJian.state.time * 100) / 100, badge: (() => { const b = document.querySelector('#tlRate'); return b && !b.hidden ? b.textContent : null; })() })`);

  // 1) J/K/L
  await evaluate(`window.__aiJian.state.time = 30; true`);
  await sleep(200);
  await key('l', 'KeyL', 76);
  await sleep(900);
  const playing1 = await readState();
  await key('l', 'KeyL', 76);   // 2×
  await sleep(600);
  const fast = await readState();
  await key('k', 'KeyK', 75);
  await sleep(300);
  const paused = await readState();
  // 倒放
  await evaluate(`window.__aiJian.state.time = 30; true`);
  await key('j', 'KeyJ', 74);
  await sleep(900);
  const reverse = await readState();
  await key('k', 'KeyK', 75);
  await sleep(200);

  // 2) 标记列表
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    p.markers = [{ id: 'm1', t: 4, label: '00:04.00' }, { id: 'm2', t: 12, label: '00:12.00' }];
    window.__aiJian.renderAll();
  })()`);
  await sleep(400);
  const list = await evaluate(`(() => {
    const box = document.querySelector('#tlMarkerList');
    if (!box) return null;
    return { hidden: box.hidden, head: box.querySelector('.mk-head')?.textContent, times: [...box.querySelectorAll('.mk-time')].map((b) => b.textContent) };
  })()`);
  const firstBtn = await evaluate(`(() => { const b = document.querySelector('#tlMarkerList .mk-time'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  if (firstBtn) {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: firstBtn.x, y: firstBtn.y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: firstBtn.x, y: firstBtn.y, button: 'left', clickCount: 1 });
    await sleep(300);
  }
  const jumped = await evaluate(`Math.round(window.__aiJian.state.time * 100) / 100`);
  const delBtn = await evaluate(`(() => { const b = document.querySelector('#tlMarkerList .mk-del'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  if (delBtn) {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: delBtn.x, y: delBtn.y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: delBtn.x, y: delBtn.y, button: 'left', clickCount: 1 });
    await sleep(400);
  }
  const afterDel = await evaluate(`({ count: window.__aiJian.state.project.markers.length, times: [...document.querySelectorAll('#tlMarkerList .mk-time')].map((b) => b.textContent) })`);

  // 3) 适配后播放头位置
  await evaluate(`window.__aiJian.state.time = 120; true`);
  await evaluate(`document.querySelector('#tlZoomFit').click()`);
  await sleep(600);
  const fit = await evaluate(`(() => {
    const s = document.querySelector('#tlScroll');
    const head = document.querySelector('#tlPlayhead').getBoundingClientRect();
    return { zoom: Math.round(window.__aiJian.state.zoom * 10) / 10, scroll: Math.round(s.scrollLeft), headX: Math.round(head.x), viewW: s.clientWidth };
  })()`);

  // 4) 贴到上一段结尾
  const clipInfo = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const track = p.tracks.find((t) => (t.clips ?? []).length > 3);
    const clips = [...track.clips].sort((a, b) => a.start - b.start);
    const target = clips[clips.length - 1];
    const prevEnd = Math.max(...clips.filter((c) => c !== target).map((c) => c.start + c.duration));
    window.__aiJian.state.selected = { trackId: track.id, clipId: target.id };
    window.__aiJian.renderAll();
    const el = document.querySelector('.tl-clip[data-clip-id="' + target.id + '"]');
    const r = el?.getBoundingClientRect();
    return { id: target.id, before: Math.round(target.start * 100) / 100, prevEnd: Math.round(prevEnd * 100) / 100, x: r ? Math.round(r.x + r.width / 2) : null, y: r ? Math.round(r.y + r.height / 2) : null, visible: Boolean(r && r.x > 0 && r.x < innerWidth) };
  })()`);
  let snap = null;
  if (clipInfo.visible) {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: clipInfo.x, y: clipInfo.y, button: 'right', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: clipInfo.x, y: clipInfo.y, button: 'right', clickCount: 1 });
    await sleep(400);
    const btn = await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes('贴到上一段结尾')); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    if (btn) {
      await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
      await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: btn.x, y: btn.y, button: 'left', clickCount: 1 });
      await sleep(400);
      snap = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips).find((x) => x.id === ${JSON.stringify(clipInfo.id)}); return Math.round(c.start * 100) / 100; })()`);
      await key('z', 'KeyZ', 90, 2);
      await sleep(400);
    }
  }
  const restored = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips).find((x) => x.id === ${JSON.stringify(clipInfo.id)}); return Math.round(c.start * 100) / 100; })()`);
  // 清标记
  await evaluate(`(() => { window.__aiJian.state.project.markers = []; window.__aiJian.renderAll(); return true; })()`);
  return { playing1, fast, paused, reverse, list, jumped, afterDel, fit, clipInfo, snap, restored };
}

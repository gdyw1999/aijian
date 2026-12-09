// 真实窗口：切分后选中右半段、标记上一个/下一个、按时间排序、只切视频、迷你刻度条
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: 'http://127.0.0.1:7717/?bench=1#timeline/p-aijian-promo' });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(1600);
  const click = async (x, y, button = 'left') => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 });
  };
  const center = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) }; })()`);
  const key = async (k, code, vk, modifiers = 0) => {
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers });
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
  };

  // 1) 切分后选中右半段：选中一个视频片段 → S 切开 → 看选中是不是右半段
  const before = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const track = p.tracks.find((t) => t.id === 't-v1');
    const clip = [...track.clips].sort((a, b) => a.start - b.start)[2];
    window.__aiJian.state.selected = { trackId: track.id, clipId: clip.id };
    window.__aiJian.state.time = clip.start + clip.duration / 2;
    window.__aiJian.renderAll();
    return { id: clip.id, trackId: track.id, start: clip.start, dur: clip.duration, cut: Math.round((clip.start + clip.duration / 2) * 100) / 100 };
  })()`);
  await key('s', 'KeyS', 83);
  await sleep(500);
  const afterSplit = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const sel = window.__aiJian.state.selected;
    const clip = p.tracks.flatMap((t) => t.clips).find((c) => c.id === sel?.clipId);
    return { selectedStart: clip ? Math.round(clip.start * 100) / 100 : null, selectedDur: clip ? Math.round(clip.duration * 100) / 100 : null, isRightHalf: clip ? Math.abs(clip.start - ${before.cut}) < 0.02 : false };
  })()`);
  await key('z', 'KeyZ', 90, 2);
  await sleep(400);

  // 2) 标记：上一个/下一个 + 排序
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    p.markers = [{ id: 'a', t: 9.96, label: 'm2' }, { id: 'b', t: 2, label: 'm1' }, { id: 'c', t: 30, label: 'm3' }];
    window.__aiJian.state.time = 10;
    window.__aiJian.renderAll();
  })()`);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(400);
  const head = await evaluate(`(() => { const h = document.querySelector('#tlMarkerList .mk-head'); return h ? [...h.querySelectorAll('button')].map((b) => b.title || b.textContent) : null; })()`);
  const prevBtn = await evaluate(`(() => { const b = [...document.querySelectorAll('#tlMarkerList .mk-head button')].find((x) => x.textContent === '◀'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  if (prevBtn) await click(prevBtn.x, prevBtn.y);
  await sleep(350);
  const afterPrev = await evaluate(`Math.round(window.__aiJian.state.time * 100) / 100`);
  const nextBtn = await evaluate(`(() => { const b = [...document.querySelectorAll('#tlMarkerList .mk-head button')].find((x) => x.textContent === '▶'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  if (nextBtn) await click(nextBtn.x, nextBtn.y);
  await sleep(350);
  const afterNext = await evaluate(`Math.round(window.__aiJian.state.time * 100) / 100`);
  const sortBtn = await evaluate(`(() => { const b = [...document.querySelectorAll('#tlMarkerList .mk-head button')].find((x) => x.textContent === '⇅'); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  if (sortBtn) await click(sortBtn.x, sortBtn.y);
  await sleep(400);
  const afterSort = await evaluate(`window.__aiJian.state.project.markers.map((m) => m.t)`);

  // 3) 只切视频 vs 全部轨
  const setupSplit = () => evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const v = p.tracks.find((t) => t.id === 't-v1');
    const clip = [...v.clips].sort((a, b) => a.start - b.start)[3];
    const t = Math.round((clip.start + clip.duration / 2) * 100) / 100;
    p.markers = [{ id: 'mk', t, label: '切点' }];
    window.__aiJian.renderAll();
    return { t, textClips: p.tracks.find((x) => x.id === 't-text').clips.length, videoClips: v.clips.length };
  })()`);
  const menuItem = async (label) => {
    const ruler = await evaluate(`(() => { const r = document.querySelector('#tlRuler').getBoundingClientRect(); return { x: Math.round(r.left + 400), y: Math.round(r.top + r.height / 2) }; })()`);
    await evaluate(`(() => { const r = document.querySelector('#tlRuler'); const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 400, clientY: b.top + 12, button: 2 })); return true; })()`);
    await sleep(300);
    const btn = await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes(${JSON.stringify(label)})); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    const labels = await evaluate(`[...document.querySelectorAll('.tl-menu button')].map((b) => b.textContent)`);
    if (btn) await click(btn.x, btn.y);
    await sleep(600);
    return { btn: Boolean(btn), labels };
  };
  const s1 = await setupSplit();
  const m1 = await menuItem('只切视频');
  const afterVideoOnly = await evaluate(`(() => { const p = window.__aiJian.state.project; return { video: p.tracks.find((t) => t.id === 't-v1').clips.length, text: p.tracks.find((t) => x => 0).clips } })()`.replace(`.find((t) => x => 0)`, `.find((t) => t.id === 't-text')`));
  await key('z', 'KeyZ', 90, 2);
  await sleep(400);
  const s2 = await setupSplit();
  const m2 = await menuItem('全部轨');
  const afterAll = await evaluate(`(() => { const p = window.__aiJian.state.project; return { video: p.tracks.find((t) => t.id === 't-v1').clips.length, text: p.tracks.find((t) => t.id === 't-text').clips.length }; })()`);
  await key('z', 'KeyZ', 90, 2);
  await sleep(400);
  const restored = await evaluate(`(() => { const p = window.__aiJian.state.project; return { video: p.tracks.find((t) => t.id === 't-v1').clips.length, text: p.tracks.find((t) => t.id === 't-text').clips.length }; })()`);

  // 4) 迷你刻度条
  const mini = await evaluate(`(() => {
    const bar = document.querySelector('#tlMinimap');
    if (!bar) return null;
    const r = bar.getBoundingClientRect();
    const marks = bar.querySelectorAll('.tl-mini-mark').length;
    const view = bar.querySelector('.tl-mini-view');
    return { h: Math.round(r.height), w: Math.round(r.width), x: Math.round(r.x), y: Math.round(r.y), marks, viewW: view ? Math.round(view.getBoundingClientRect().width) : null };
  })()`);
  let miniClick = null;
  if (mini) {
    await click(mini.x + Math.round(mini.w * 0.5), mini.y + Math.round(mini.h / 2));
    await sleep(400);
    miniClick = await evaluate(`({ time: Math.round(window.__aiJian.state.time * 10) / 10, dur: Math.round(window.__aiJian.state.project.duration * 10) / 10 })`);
  }
  await evaluate(`(() => { window.__aiJian.state.project.markers = []; window.__aiJian.renderAll(); return true; })()`);
  return { before, afterSplit, head, afterPrev, afterNext, afterSort, s1, m1, afterVideoOnly, s2, m2, afterAll, restored, mini, miniClick };
}

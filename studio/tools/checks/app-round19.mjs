// 真实窗口：迷你条拖动视口、选中高亮、统一下幕样式、导出前检查
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: 'http://127.0.0.1:7717/?bench=1#timeline/p-splittest' });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(1600);
  const click = async (x, y) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const center = (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2), w: Math.round(r.width), h: Math.round(r.height) }; })()`);

  // 1) 选中片段 → 迷你条出现高亮
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const v = p.tracks.find((t) => t.id === 't-v1');
    const clip = [...v.clips].sort((a, b) => a.start - b.start)[4];
    window.__aiJian.state.selected = { trackId: v.id, clipId: clip.id };
    window.__aiJian.renderAll();
  })()`);
  await sleep(400);
  const selHi = await evaluate(`(() => { const s = document.querySelector('.tl-mini-sel'); const bar = document.querySelector('#tlMinimap'); if (!s) return null; const r = s.getBoundingClientRect(); const b = bar.getBoundingClientRect(); return { w: Math.round(r.width), left: Math.round(r.x - b.x) }; })()`);

  // 2) 拖动迷你条上的视口块
  const view = await evaluate(`(() => { const v = document.querySelector('.tl-mini-view'); const r = v.getBoundingClientRect(); return { x: Math.round(r.x + Math.min(20, r.width / 2)), y: Math.round(r.y + r.height / 2), w: Math.round(r.width) }; })()`);
  const scrollBefore = await evaluate(`Math.round(document.querySelector('#tlScroll').scrollLeft)`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: view.x, y: view.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: view.x + 220, y: view.y, button: 'left' });
  await sleep(300);
  const scrollDuring = await evaluate(`Math.round(document.querySelector('#tlScroll').scrollLeft)`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: view.x + 220, y: view.y, button: 'left', clickCount: 1 });
  await sleep(200);
  const scrollAfter = await evaluate(`Math.round(document.querySelector('#tlScroll').scrollLeft)`);

  // 3) 统一字幕样式
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const t = p.tracks.find((x) => x.kind === 'text');
    const clip = [...t.clips].sort((a, b) => a.start - b.start)[0];
    clip.size = 48;
    clip.y = 0.88;
    window.__aiJian.state.selected = { trackId: t.id, clipId: clip.id };
    window.__aiJian.renderAll();
  })()`);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(600);
  const unifyBtn = await evaluate(`(() => { const b = [...document.querySelectorAll('#tlInspBody button')].find((x) => x.textContent.includes('照这条统一')); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
  let unify = null;
  if (unifyBtn) {
    await click(unifyBtn.x, unifyBtn.y);
    await sleep(500);
    const dialog = await evaluate(`Boolean(document.querySelector('#askDialog[open]'))`);
    if (dialog) {
      const ok = await evaluate(`(() => { const b = [...document.querySelectorAll('#askDialog button')].find((x) => /统一|确定/.test(x.textContent)); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
      await click(ok.x, ok.y);
      await sleep(600);
    }
    unify = await evaluate(`(() => {
      const p = window.__aiJian.state.project;
      const all = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips ?? []);
      const sizes = [...new Set(all.map((c) => c.size))];
      const ys = [...new Set(all.map((c) => c.y))];
      return { count: all.length, sizes, ys };
    })()`);
  }

  // 4) 导出前检查：造几个问题（空轨 + 无音频 + 超长字幕）
  const preflightSetup = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const track = p.tracks.find((t) => t.id === 't-v2') ?? { id: 't-empty', kind: 'video', name: '空轨测试', clips: [] };
    if (!p.tracks.some((t) => t.id === 't-empty')) p.tracks.push({ id: 't-empty', kind: 'video', name: '空轨测试', clips: [] });
    const texts = p.tracks.filter((t) => t.kind === 'text').flatMap((t) => t.clips);
    const c = texts[0];
    c.text = '这是一条非常非常长的字幕用来测试导出前检查会不会提示语速太快的问题';
    c.duration = 1.2;
    p.markers = [];
    window.__aiJian.renderAll();
    return { emptyTracks: p.tracks.filter((t) => !(t.clips ?? []).length).length, textLen: c.text.length, dur: c.duration };
  })()`);
  const exportBtn = await center('#tlExport');
  await click(exportBtn.x, exportBtn.y);
  await sleep(700);
  const checkDialog = await evaluate(`(() => {
    const d = document.querySelector('#askDialog');
    if (!d || !d.open) return null;
    return { title: d.querySelector('#askTitle')?.textContent, message: d.querySelector('#askMessage')?.textContent };
  })()`);
  // 取消掉，别真导出
  if (checkDialog) {
    const cancel = await evaluate(`(() => { const b = [...document.querySelectorAll('#askDialog button')].find((x) => /取消|回去改/.test(x.textContent)); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    await click(cancel.x, cancel.y);
    await sleep(400);
  }
  const exportOpen = await evaluate(`Boolean(document.querySelector('#exportDialog')?.open)`);
  return { selHi, view, scrollBefore, scrollDuring, scrollAfter, unifyBtn: Boolean(unifyBtn), unify, preflightSetup, checkDialog, exportOpen };
}

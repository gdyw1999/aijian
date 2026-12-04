// 验证「撤销栈刷新不丢」：拖动 → 刷新 → 还能撤回去
function mouse(session, type, x, y, extra = {}) {
  return session.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1, ...extra,
  });
}

async function drag(session, from, to, steps = 6) {
  await mouse(session, 'mouseMoved', from.x, from.y, { buttons: 0 });
  await mouse(session, 'mousePressed', from.x, from.y);
  for (let i = 1; i <= steps; i += 1) {
    await mouse(session, 'mouseMoved', from.x + ((to.x - from.x) * i) / steps, from.y + ((to.y - from.y) * i) / steps);
  }
  await mouse(session, 'mouseReleased', to.x, to.y);
  await new Promise((r) => setTimeout(r, 150));
}

export default async function driver(session, { evaluate, sleep }) {
  const ready = `!!(window.__aiJian?.state?.project?.tracks?.some(t => t.clips.length))`;
  for (let i = 0; i < 150; i += 1) {
    if (await evaluate(ready)) break;
    await sleep(100);
  }
  if (!(await evaluate(ready))) return { error: '工程没加载' };

  const out = {};
  // 重置到确定状态
  await evaluate(`(() => {
    const s = window.__aiJian.state;
    const c = s.project.tracks.flatMap(t => t.clips).find(x => x.id === 'a');
    c.start = 1; c.duration = 3;
    s.selected = null; s.extra.clear();
    s.undo.length = 0; s.redo.length = 0;
    localStorage.removeItem('aijian.undo.' + s.project.id);
    window.__aiJian.renderAll();
  })()`);
  await sleep(150);

  const rect = await evaluate(`(() => {
    const el = document.querySelector('.tl-clip[data-clip-id="a"]');
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  })()`);
  const startBefore = await evaluate(`window.__aiJian.state.project.tracks.flatMap(t => t.clips).find(c => c.id === 'a').start`);

  await drag(session, { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 }, { x: rect.x + rect.w / 2 + 90, y: rect.y + rect.h / 2 });
  const afterDrag = await evaluate(`(() => {
    const s = window.__aiJian.state;
    return { start: s.project.tracks.flatMap(t => t.clips).find(c => c.id === 'a').start, undo: s.undo.length,
      saved: Boolean(localStorage.getItem('aijian.undo.' + s.project.id)) };
  })()`);
  out.drag = { before: startBefore, ...afterDrag };

  // 刷新页面
  await session.send('Page.reload');
  for (let i = 0; i < 150; i += 1) {
    await sleep(100);
    if (await evaluate(ready)) break;
  }
  const afterReload = await evaluate(`(() => {
    const s = window.__aiJian.state;
    return { start: s.project.tracks.flatMap(t => t.clips).find(c => c.id === 'a').start, undo: s.undo.length };
  })()`);
  out.reload = afterReload;

  // 刷新后撤销
  await evaluate(`window.__aiJian.undo()`);
  await sleep(300);
  out.undone = await evaluate(`(() => {
    const s = window.__aiJian.state;
    return { start: s.project.tracks.flatMap(t => t.clips).find(c => c.id === 'a').start, redo: s.redo.length };
  })()`);

  return out;
}

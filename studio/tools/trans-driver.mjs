// 转场边缘拖拽：真鼠标拖动
function mouse(session, type, x, y, extra = {}) {
  return session.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1, ...extra,
  });
}
async function dragBy(session, from, dx, steps = 5) {
  await mouse(session, 'mouseMoved', from.x, from.y, { buttons: 0 });
  await mouse(session, 'mousePressed', from.x, from.y);
  for (let i = 1; i <= steps; i += 1) {
    await mouse(session, 'mouseMoved', from.x + (dx * i) / steps, from.y);
  }
  await mouse(session, 'mouseReleased', from.x + dx, from.y);
  await new Promise((r) => setTimeout(r, 200));
}

export default async function driver(session, { evaluate, sleep }) {
  const ready = `!!(window.__aiJian?.state?.project?.tracks?.some(t => t.clips.length))`;
  for (let i = 0; i < 150; i += 1) {
    if (await evaluate(ready)) break;
    await sleep(100);
  }
  if (!(await evaluate(ready))) return { error: '工程没加载' };

  const state = () => evaluate(`(() => {
    const s = window.__aiJian.state.project;
    const clips = s.tracks.flatMap(t => t.clips);
    const a = clips.find(c => c.id === 'a');
    const b = clips.find(c => c.id === 'b');
    return { aDur: a.duration, bTrans: b.transitionIn?.duration ?? 0, bStart: b.start };
  })()`);
  const gripPos = () => evaluate(`(() => {
    const g = document.querySelector('.tl-trans-grip');
    if (!g) return null;
    const r = g.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);

  const out = { before: await state() };
  out.hasGrip = Boolean(await gripPos());
  if (!out.hasGrip) return out;

  // 往右拖 24px（zoom 60 → +0.4s）
  let g = await gripPos();
  await dragBy(session, g, 24);
  out.afterRight = await state();

  // 再往左猛拖，应该夹在下限 0.1
  g = await gripPos();
  await dragBy(session, g, -400);
  out.afterLeft = await state();

  return out;
}

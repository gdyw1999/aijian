// 交互驱动：用 CDP 发真实鼠标事件，验证拖拽 / 吸附 / 框选
function mouse(session, type, x, y, extra = {}) {
  if (![x, y].every((v) => Number.isFinite(v))) throw new Error(`坐标不是数字：${type} ${x},${y}`);
  return session.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1, ...extra,
  });
}

async function drag(session, from, to, { steps = 6, modifiers = 0 } = {}) {
  await mouse(session, 'mouseMoved', from.x, from.y, { buttons: 0, modifiers });
  await mouse(session, 'mousePressed', from.x, from.y, { modifiers });
  for (let i = 1; i <= steps; i += 1) {
    await mouse(session, 'mouseMoved',
      from.x + ((to.x - from.x) * i) / steps,
      from.y + ((to.y - from.y) * i) / steps,
      { modifiers });
  }
  await mouse(session, 'mouseReleased', to.x, to.y, { modifiers });
  await new Promise((r) => setTimeout(r, 120));
}

export async function driver(session, { evaluate, sleep }) {
  const ready = `!!(window.__aiJian && window.__aiJian.state.project && window.__aiJian.state.project.tracks.some(t => t.clips.length))`;
  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(ready)) break;
    await sleep(100);
  }
  if (!(await evaluate(ready))) return { error: '工程没加载' };

  // 重置成确定状态：a 在 1s，b 在 6s，各 3s
  await evaluate(`(() => {
    const s = window.__aiJian.state;
    const clips = s.project.tracks.flatMap(t => t.clips);
    const a = clips.find(c => c.id === 'a'); const b = clips.find(c => c.id === 'b');
    a.start = 1; a.duration = 3; b.start = 6; b.duration = 3;
    s.selected = null; s.extra.clear();
    window.__aiJian.renderAll();
  })()`);
  await sleep(200);

  const rectOf = (id) => evaluate(`(() => {
    const el = document.querySelector('.tl-clip[data-clip-id="${id}"]');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  })()`);
  const laneRect = () => evaluate(`(() => {
    const l = document.querySelector('.tl-lane.video');
    if (!l) return null;
    const r = l.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  })()`);
  const clipState = (id) => evaluate(`(() => {
    const c = window.__aiJian.state.project.tracks.flatMap(t => t.clips).find(x => x.id === '${id}');
    return c ? { start: c.start, duration: c.duration } : null;
  })()`);
  const zoom = await evaluate('window.__aiJian.state.zoom');
  const out = {};

  // 1) 平拖 120px
  const a = await rectOf('a');
  const before = await clipState('a');
  await drag(session, { x: a.x + a.w / 2, y: a.y + a.h / 2 }, { x: a.x + a.w / 2 + 120, y: a.y + a.h / 2 });
  const after = await clipState('a');
  out.drag = {
    before: before.start,
    after: after.start,
    moved: Math.round((after.start - before.start) * 100) / 100,
    expect: Math.round((120 / zoom) * 100) / 100,
  };

  // 2) 吸到 b 的起点：差 3px
  const a2 = await rectOf('a');
  const bState = await clipState('b');
  const a2State = await clipState('a');
  const dx = (bState.start - a2State.start) * zoom + 3;
  await drag(session, { x: a2.x + a2.w / 2, y: a2.y + a2.h / 2 }, { x: a2.x + a2.w / 2 + dx, y: a2.y + a2.h / 2 });
  const snapped = await clipState('a');
  out.snap = { start: snapped.start, bStart: bState.start, exact: Math.abs(snapped.start - bState.start) < 0.01 };

  // 3) Alt 拖：先挪开再拖，应该精确跟手不吸附
  const a3 = await rectOf('a');
  const a3State = await clipState('a');
  await drag(session, { x: a3.x + a3.w / 2, y: a3.y + a3.h / 2 }, { x: a3.x + a3.w / 2 - a3State.start * zoom, y: a3.y + a3.h / 2 });
  const moved = await clipState('a');
  const a4 = await rectOf('a');
  await drag(session, { x: a4.x + a4.w / 2, y: a4.y + a4.h / 2 }, { x: a4.x + a4.w / 2 + 45, y: a4.y + a4.h / 2 }, { modifiers: 1 });
  const alt = await clipState('a');
  out.alt = {
    from: moved.start,
    start: alt.start,
    expect: Math.round((moved.start + 45 / zoom) * 100) / 100,
    snappedToB: Math.abs(alt.start - bState.start) < 0.01,
  };

  // 4) 框选：从轨道左边的空白处横着拖过两个片段
  await evaluate(`(() => { const s = window.__aiJian.state; s.selected = null; s.extra.clear(); window.__aiJian.renderAll(); })()`);
  await evaluate(`(() => {
    const s = window.__aiJian.state;
    const clips = s.project.tracks.flatMap(t => t.clips);
    clips.find(c => c.id === 'a').start = 1;
    clips.find(c => c.id === 'b').start = 6;
    window.__aiJian.renderAll();
  })()`);
  await sleep(150);
  const lane = await laneRect();
  const ca = await rectOf('a');
  const cb = await rectOf('b');
  const y = ca.y + ca.h / 2;
  // 起点要避开播放头：时间为 0 时它正好压在轨道左缘，抓那里会变成擦洗
  const from = { x: lane.x + 26, y: lane.y + 6 };
  const to = { x: Math.max(ca.x + ca.w, cb.x + cb.w) + 10, y: lane.y + lane.h - 6 };
  out.marqueeBox = { from, to, lane, ca, cb };
  await drag(session, from, to, { steps: 8 });
  out.marquee = await evaluate(`(() => {
    const s = window.__aiJian.state;
    return { selected: s.selected?.clipId ?? null, extra: Array.from(s.extra) };
  })()`);

  // 5) 点空白清空
  await drag(session, { x: lane.x + 20, y: lane.y + lane.h - 4 }, { x: lane.x + 21, y: lane.y + lane.h - 4 }, { steps: 2 });
  out.clickEmpty = await evaluate(`(() => {
    const s = window.__aiJian.state;
    return { selected: s.selected, extra: s.extra.size };
  })()`);

  // 6) 从素材库拖到轨道（HTML5 拖放）
  const beforeDrop = await evaluate('window.__aiJian.state.project.tracks.flatMap(t => t.clips).length');
  out.drop = await evaluate(`(() => {
    const s = window.__aiJian.state;
    const path = s.project.tracks.flatMap(t => t.clips).find(c => c.src)?.src;
    if (!path) return { error: '没有素材路径' };
    s.media.set(path, { info: { name: 'clip.mp4', kind: 'video', duration: 6, width: 640, height: 360 }, el: null });
    const lane = document.querySelector('.tl-lane.video');
    const r = lane.getBoundingClientRect();
    const dt = new DataTransfer();
    dt.setData('text/aijian-media', path);
    lane.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 300, clientY: r.top + 20 }));
    lane.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 300, clientY: r.top + 20 }));
    const clips = s.project.tracks.flatMap(t => t.clips);
    return { path, count: clips.length, added: clips.filter(c => c.src === path).length };
  })()`);
  out.drop.before = beforeDrop;

  return out;
}

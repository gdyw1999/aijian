// 验证「手画多边形蒙版」的交互：选类型 → 点三下 → Enter → 生成遮罩
function mouse(session, type, x, y, extra = {}) {
  return session.send('Input.dispatchMouseEvent', {
    type, x, y, button: 'left', clickCount: 1, buttons: type === 'mouseReleased' ? 0 : 1, ...extra,
  });
}
async function click(session, x, y) {
  await mouse(session, 'mouseMoved', x, y, { buttons: 0 });
  await mouse(session, 'mousePressed', x, y);
  await mouse(session, 'mouseReleased', x, y);
  await new Promise((r) => setTimeout(r, 120));
}
async function pressEnter(session) {
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 });
}

export default async function driver(session, { evaluate, sleep }) {
  const ready = `!!(window.__aiJian?.state?.project?.tracks?.some(t => t.clips.length))`;
  for (let i = 0; i < 150; i += 1) {
    if (await evaluate(ready)) break;
    await sleep(100);
  }
  if (!(await evaluate(ready))) return { error: '工程没加载' };

  const out = {};
  // 选中片段（点一下片段）
  const clipRect = await evaluate(`(() => {
    const el = document.querySelector('.tl-clip[data-clip-id="v"]');
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  await click(session, clipRect.x, clipRect.y);
  await sleep(300);

  // 把蒙版类型选成「手画多边形」
  out.switched = await evaluate(`(() => {
    const sels = [...document.querySelectorAll('select')];
    const sel = sels.find((s) => [...s.options].some((o) => o.value === 'polygon'));
    if (!sel) return { ok: false, reason: '找不到蒙版下拉' };
    sel.value = 'polygon';
    sel.dispatchEvent(new Event('change', { bubbles: true }));
    return { ok: true };
  })()`);
  await sleep(250);
  out.drawing = await evaluate(`Boolean(window.__aiJian.state.maskDraw)`);

  // 在画布上点三个点
  const cv = await evaluate(`(() => {
    const c = document.getElementById('tlCanvas');
    const r = c.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  })()`);
  const pts = [[0.3, 0.3], [0.7, 0.3], [0.5, 0.72]];
  for (const [px, py] of pts) await click(session, cv.x + cv.w * px, cv.y + cv.h * py);
  out.points = await evaluate(`window.__aiJian.state.maskDraw?.points?.length ?? 0`);

  await pressEnter(session);
  await sleep(1600);

  out.mask = await evaluate(`(() => {
    const c = window.__aiJian.state.project.tracks.flatMap(t => t.clips).find(x => x.id === 'v');
    const m = c?.mask;
    return m ? { type: m.type, points: m.points?.length ?? 0, hasFile: Boolean(m.file) } : null;
  })()`);
  out.done = await evaluate(`!window.__aiJian.state.maskDraw`);
  return out;
}

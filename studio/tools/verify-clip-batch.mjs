// 片段菜单里的批量动作：拆分 / 加转场 / 淡入淡出
export default async function driver(session, { evaluate, sleep }) {
  const mouse = async (x, y, modifiers = 0, button = 'left') => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1, modifiers });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1, modifiers });
  };
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; })()`);
  const state = () => evaluate(`(() => {
    const p = window.__aiJian.state.project;
    return p.tracks.map((t) => ({ id: t.id, clips: t.clips.length, trans: t.clips.filter((c) => c.transitionIn).length, fades: t.clips.filter((c) => c.fadeIn).length }));
  })()`);
  const menuClick = (re) => evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => new RegExp(${JSON.stringify(re)}).test(x.textContent)); b?.click(); return Boolean(b); })()`);
  const openMenuAt = async (sel) => {
    const r = await rect(sel);
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.cx, y: r.cy, button: 'right', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.cx, y: r.cy, button: 'right', clickCount: 1 });
    await sleep(350);
  };

  for (let i = 0; i < 120; i += 1) {
    if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break;
    await sleep(150);
  }
  await sleep(700);

  // 播放头放到 2s（第一段 0–6s 之内）
  await evaluate(`window.__aiJian?.setTime?.(2)`);
  await sleep(200);
  const before = await state();

  // 1) 拆分
  await openMenuAt('#tlTracks .tl-track:nth-child(3) .tl-clip');
  const splitLabel = await evaluate(`document.querySelector('.tl-menu button')?.textContent`);
  await menuClick('拆分');
  await sleep(500);
  const afterSplit = await state();

  // 2) 多选 + 批量转场
  const clips = await evaluate(`(() => [...document.querySelectorAll('#tlTracks .tl-track:nth-child(3) .tl-clip')].slice(1, 3).map((c) => { const r = c.getBoundingClientRect(); return { cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; }))()`);
  await mouse(clips[0].cx, clips[0].cy);
  await sleep(200);
  await mouse(clips[1].cx, clips[1].cy, 8);
  await sleep(250);
  await openMenuAt('#tlTracks .tl-track:nth-child(3) .tl-clip:nth-child(2)');
  const transLabel = await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => /转场/.test(x.textContent)); return b?.textContent ?? null; })()`);
  await menuClick('转场');
  await sleep(600);
  const afterTrans = await state();

  // 3) 批量淡入淡出
  await openMenuAt('#tlTracks .tl-track:nth-child(3) .tl-clip:nth-child(2)');
  await menuClick('淡入淡出');
  await sleep(600);
  const afterFade = await state();

  // 4) 撤销三次
  for (let i = 0; i < 3; i += 1) {
    await evaluate(`document.querySelector('#tlUndo').click()`);
    await sleep(250);
  }
  const afterUndo = await state();

  return { before, splitLabel, afterSplit, transLabel, afterTrans, afterFade, afterUndo };
}

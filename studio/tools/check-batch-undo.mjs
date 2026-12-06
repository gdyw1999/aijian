export default async function driver(session, { evaluate, sleep }) {
  const mouse = async (x, y, mods = 0) => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, modifiers: mods });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, modifiers: mods });
  };
  const rect = async (sel) => evaluate(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; })()`);
  const stat = () => evaluate(`(() => { const t = window.__aiJian.state.project.tracks.find((x) => x.id === 't-v3'); return { trans: t.clips.filter((c) => c.transitionIn).length, fades: t.clips.filter((c) => c.fadeIn).length, depth: window.__aiJian.state.undo.length }; })()`);
  const menuClick = (re) => evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => new RegExp(${JSON.stringify(re)}).test(x.textContent)); b?.click(); return Boolean(b); })()`);
  const openMenu = async (sel) => {
    const r = await rect(sel);
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: r.cx, y: r.cy, button: 'right', clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: r.cx, y: r.cy, button: 'right', clickCount: 1 });
    await sleep(350);
  };
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length >= 3`)) break; await sleep(150); }
  await sleep(700);
  const clips = await evaluate(`(() => [...document.querySelectorAll('#tlTracks .tl-track:nth-child(3) .tl-clip')].slice(1, 3).map((c) => { const r = c.getBoundingClientRect(); return { cx: Math.round(r.x + r.width / 2), cy: Math.round(r.y + r.height / 2) }; }))()`);
  await mouse(clips[0].cx, clips[0].cy);
  await sleep(200);
  await mouse(clips[1].cx, clips[1].cy, 8);
  await sleep(250);
  const s0 = await stat();
  await openMenu('#tlTracks .tl-track:nth-child(3) .tl-clip:nth-child(2)');
  const label = await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => /转场/.test(x.textContent)); return b?.textContent ?? null; })()`);
  await menuClick('转场');
  await sleep(500);
  const s1 = await stat();
  await openMenu('#tlTracks .tl-track:nth-child(3) .tl-clip:nth-child(2)');
  await menuClick('淡入淡出');
  await sleep(500);
  const s2 = await stat();
  await evaluate(`document.querySelector('#tlUndo').click()`);
  await sleep(400);
  const s3 = await stat();
  await evaluate(`document.querySelector('#tlUndo').click()`);
  await sleep(400);
  const s4 = await stat();
  return { s0, label, s1, s2, s3, s4 };
}

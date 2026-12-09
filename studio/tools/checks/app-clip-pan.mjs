// 真实窗口：拖片段到右边缘也会自动滚（拖完撤销复原）
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: 'http://127.0.0.1:7717/?bench=1#timeline/p-aijian-promo' });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(1800);
  const info = await evaluate(`(() => {
    const s = document.querySelector('#tlScroll');
    const r = s.getBoundingClientRect();
    const clips = [...document.querySelectorAll('.tl-clip')];
    const el = clips.find((c) => c.getBoundingClientRect().width > 40) || clips[0];
    const cr = el.getBoundingClientRect();
    const p = window.__aiJian.state.project;
    const track = p.tracks.find((t) => (t.clips ?? []).some((c) => c.id === el.dataset.clipId));
    const clip = track.clips.find((c) => c.id === el.dataset.clipId);
    return { right: Math.round(r.right), x: Math.round(cr.x + 20), y: Math.round(cr.y + cr.height / 2), id: el.dataset.clipId, start: clip.start, dur: clip.duration };
  })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: info.x, y: info.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: info.right - 4, y: info.y, button: 'left' });
  await sleep(1200);
  const during = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const clip = p.tracks.flatMap((t) => t.clips).find((c) => c.id === ${JSON.stringify(info.id)});
    return { scroll: Math.round(document.querySelector('#tlScroll').scrollLeft), start: Math.round(clip.start * 100) / 100 };
  })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: info.right - 4, y: info.y, button: 'left', clickCount: 1 });
  await sleep(300);
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'z', code: 'KeyZ', windowsVirtualKeyCode: 90, modifiers: 2 });
  await sleep(500);
  const after = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const clip = p.tracks.flatMap((t) => t.clips).find((c) => c.id === ${JSON.stringify(info.id)});
    return { start: Math.round(clip.start * 100) / 100 };
  })()`);
  return { info, during, after };
}

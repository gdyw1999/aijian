export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: `http://127.0.0.1:7717/?bench=1&t=${Date.now()}#timeline/p-splittest` });
  for (let i = 0; i < 60; i += 1) { await sleep(300); const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0); if (n > 0) break; }
  await sleep(2200);
  const setup = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const a = p.tracks.find((t) => t.kind === 'audio' && (t.clips ?? []).length);
    const c = a.clips[0];
    c.muted = true;
    window.__aiJian.renderAll();
    const bar = document.querySelector('#tlMinimap').getBoundingClientRect();
    const frac = (c.start + c.duration / 2) / p.duration;
    return { x: Math.round(bar.x + bar.width * frac), y: Math.round(bar.y + 8), label: c.label };
  })()`);
  await sleep(500);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: setup.x, y: setup.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: setup.x, y: setup.y, button: 'left', clickCount: 1 });
  await sleep(700);
  const after = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const a = p.tracks.find((t) => t.kind === 'audio');
    const muted = a.clips.filter((c) => c.muted).length;
    return { mutedClips: muted, tip: document.querySelector('#tlTip')?.textContent ?? '', time: Math.round(window.__aiJian.state.time * 10) / 10 };
  })()`);
  return { setup, after };
}

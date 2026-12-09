export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: `http://127.0.0.1:7717/?bench=1&t=${Date.now()}#timeline/p-splittest` });
  for (let i = 0; i < 60; i += 1) { await sleep(300); const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0); if (n > 0) break; }
  await sleep(2200);
  // 点被自动压低的 BGM 段（蓝色），音量不该变
  const bgm = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const a = p.tracks.find((t) => t.id === 't-a2');
    const c = a.clips[0];
    const bar = document.querySelector('#tlMinimap').getBoundingClientRect();
    const frac = (c.start + c.duration / 2) / p.duration;
    return { x: Math.round(bar.x + bar.width * frac), y: Math.round(bar.y + 8), vol: c.volume, duck: c.duck, label: c.label };
  })()`);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: bgm.x, y: bgm.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: bgm.x, y: bgm.y, button: 'left', clickCount: 1 });
  await sleep(700);
  const after = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const a = p.tracks.find((t) => t.id === 't-a2');
    return { vols: a.clips.map((c) => c.volume), tip: document.querySelector('#tlTip')?.textContent ?? '' };
  })()`);
  // 普通低音量（非 duck）仍能恢复
  const low = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const a = p.tracks.find((t) => t.id === 't-a1');
    const c = a.clips[0];
    c.volume = 0.2; delete c.duck; c.muted = false;
    window.__aiJian.renderAll();
    const bar = document.querySelector('#tlMinimap').getBoundingClientRect();
    return { x: Math.round(bar.x + bar.width * ((c.start + c.duration / 2) / p.duration)), y: Math.round(bar.y + 8) };
  })()`);
  await sleep(600);
  await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: low.x, y: low.y, button: 'left', clickCount: 1 });
  await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: low.x, y: low.y, button: 'left', clickCount: 1 });
  await sleep(700);
  const lowAfter = await evaluate(`(() => { const p = window.__aiJian.state.project; return { vol: p.tracks.find((t) => t.id === 't-a1').clips[0].volume, tip: document.querySelector('#tlTip')?.textContent ?? '' }; })()`);
  return { bgm, after, low, lowAfter };
}

export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  // ④ 静音 → 预览音量
  await evaluate(`(() => { const p = window.__aiJian.state.project; const t = p.tracks.find((x) => x.id === 't-a1'); t.muted = false; const c = t.clips[0]; window.__aiJian.state.selected = { trackId: 't-a1', clipId: c.id }; window.__aiJian.setTime(1); window.__aiJian.renderAll(); })()`);
  await sleep(400);
  await evaluate(`document.querySelector('#tlPlay').click()`);
  await sleep(1200);
  const unmuted = await evaluate(`window.__aiJian.previewState?.()`);
  // Alt+M 静音
  await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77, modifiers: 1 });
  await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'm', code: 'KeyM', windowsVirtualKeyCode: 77, modifiers: 1 });
  await sleep(1200);
  const muted = await evaluate(`({ state: window.__aiJian.previewState?.(), trackMuted: window.__aiJian.state.project.tracks.find((x) => x.id === 't-a1').muted })`);
  await evaluate(`document.querySelector('#tlPlay').click()`);
  await sleep(300);
  return { unmuted, muted };
}

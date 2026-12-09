export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(900);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(400);
  await evaluate(`(() => { const p = window.__aiJian.state.project; const c = p.tracks.flatMap((t) => t.clips)[0]; window.__aiJian.state.selected = { trackId: 't-v1', clipId: c.id }; window.__aiJian.renderAll(); })()`);
  await sleep(500);
  await evaluate(`document.querySelectorAll('.insp-sec').forEach((d) => { d.open = true; })`);
  await sleep(400);
  // 找「锁定比例」勾选框
  const before = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0]; return { crop: { ...c.frame.crop }, lock: localStorage.getItem('aijian.cropLock') }; })()`);
  await evaluate(`(() => {
    const lab = [...document.querySelectorAll('#tlInspBody label.insp-inline')].find((l) => /锁定比例/.test(l.textContent));
    const box = lab?.querySelector('input');
    box.checked = true;
    box.dispatchEvent(new Event('change'));
  })()`);
  await sleep(300);
  // 改裁切宽 0.6 → 0.4
  const changed = await evaluate(`(() => {
    const rows = [...document.querySelectorAll('#tlInspBody .insp-row')];
    const row = rows.find((r) => r.querySelector('span')?.textContent === '裁切宽');
    if (!row) return 'no row';
    const input = row.querySelector('input');
    input.value = '0.4';
    input.dispatchEvent(new Event('change'));
    return 'ok';
  })()`);
  await sleep(700);
  const after = await evaluate(`(() => { const c = window.__aiJian.state.project.tracks.flatMap((t) => t.clips)[0]; return { crop: { ...c.frame.crop }, lock: localStorage.getItem('aijian.cropLock') }; })()`);
  return { before, changed, after };
}

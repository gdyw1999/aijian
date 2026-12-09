// 属性面列出音量点（能删）+ 导出进度条过渡 + 单版帧数
export default async function driver(session, { evaluate, sleep }) {
  for (let i = 0; i < 120; i += 1) { if (await evaluate(`document.querySelectorAll('.tl-clip').length > 0`)) break; await sleep(150); }
  await sleep(1000);
  await evaluate(`document.querySelector('[data-assist="insp"]')?.click()`);
  await sleep(400);
  await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const t = p.tracks.find((x) => x.id === 't-a1');
    t.clips[0].volumeKeys = [{ t: 1.2, v: 1.4 }, { t: 4.5, v: 0.4 }];
    window.__aiJian.state.selected = { trackId: 't-a1', clipId: 't-a1' };
    window.__aiJian.state.selected = { trackId: 't-a1', clipId: t.clips[0].id };
    window.__aiJian.renderAll();
  })()`);
  await sleep(800);
  const headsBefore = await evaluate(`[...document.querySelectorAll('#tlInspBody .insp-keys-head')].map((h) => h.textContent.trim())`);
  const rowsBefore = await evaluate(`[...document.querySelectorAll('#tlInspBody .insp-key')].filter((r) => /音量/.test(r.textContent)).map((r) => r.textContent.replace(/\\s+/g, ' ').trim())`);
  // 删掉第一个音量点
  await evaluate(`(() => { const r = [...document.querySelectorAll('#tlInspBody .insp-key')].find((x) => /音量/.test(x.textContent)); r?.querySelector('button')?.click(); })()`);
  await sleep(700);
  const after = await evaluate(`(() => {
    const c = window.__aiJian.state.project.tracks.find((t) => t.id === 't-a1').clips[0];
    return { keys: (c.volumeKeys ?? []).map((k) => k.v), rows: [...document.querySelectorAll('#tlInspBody .insp-key')].filter((r) => /音量/.test(r.textContent)).length };
  })()`);
  const barTransition = await evaluate(`getComputedStyle(document.querySelector('#tlExportFill')).transitionDuration`);
  return { headsBefore, rowsBefore, after, barTransition };
}

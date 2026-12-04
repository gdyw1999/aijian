// 在页面里跑的基准脚本（由 tools/cdp.mjs 注入）
(async () => {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const ready = () => window.__aiJian?.state?.project?.tracks?.some((t) => t.clips?.length);
  for (let i = 0; i < 120 && !ready(); i += 1) await wait(100);
  if (!ready()) return { error: '工程没加载出来' };

  const api = window.__aiJian;
  const st = api.state.project;
  const timeIt = (fn, n) => {
    const t0 = performance.now();
    for (let i = 0; i < n; i += 1) fn(i);
    return Math.round(((performance.now() - t0) / n) * 100) / 100;
  };
  const out = { canvas: `${document.getElementById('tlCanvas').width}x${document.getElementById('tlCanvas').height}` };

  // 全场：和之前一样的口径
  api.setTime(1.2);
  out['all.draw'] = timeIt(() => api.draw(), 50);
  out['all.setTime'] = timeIt((i) => api.setTime(0.2 + ((i * 0.04) % 5.8)), 80);

  // 单片段归因：拿第一个视频片段，逐项开关
  const clip = st.tracks.flatMap((t) => t.clips).find((c) => c.kind === 'video');
  for (const tr of st.tracks) for (const c of tr.clips) { c.__saved = { effects: c.effects, grade: c.grade, chroma: c.chroma, frame: c.frame }; delete c.effects; delete c.grade; delete c.chroma; delete c.frame; }
  const t0 = clip.start + 0.5;
  api.setTime(t0);
  out['one.bare'] = timeIt(() => api.draw(), 40);

  clip.effects = { grain: 0.4 };
  out['one.grain'] = timeIt(() => api.draw(), 30);
  clip.effects = { vignette: 0.6 };
  out['one.vignette'] = timeIt(() => api.draw(), 30);
  clip.effects = { pixelate: 4 };
  out['one.pixelate'] = timeIt(() => api.draw(), 30);
  clip.effects = { tone: 'warm' };
  out['one.tone'] = timeIt(() => api.draw(), 30);
  delete clip.effects;

  clip.grade = { curves: { master: [{ x: 0, y: 0 }, { x: 0.5, y: 0.6 }, { x: 1, y: 1 }] } };
  out['one.curves'] = timeIt(() => api.draw(), 30);
  delete clip.grade;

  clip.chroma = { on: true, color: '#00ff00', tol: 0.2 };
  out['one.chroma'] = timeIt(() => api.draw(), 30);
  delete clip.chroma;

  clip.frame = { width: 0.4, height: 0.4, x: 0.05, y: 0.05, radius: 10 };
  out['one.frame'] = timeIt(() => api.draw(), 30);
  delete clip.frame;

  // LUT（需要先取到，getLut 是异步的，先触发一次）
  const lutClip = st.tracks.flatMap((t) => t.clips).find((c) => c.grade?.lut || c.__saved?.grade?.lut);
  if (lutClip) {
    lutClip.grade = lutClip.__saved?.grade ?? lutClip.grade;
    api.setTime(lutClip.start + 0.5);
    api.draw();
    await wait(800);
    api.draw();
    out['one.lut'] = timeIt(() => api.draw(), 25);
  }

  // 还原
  for (const tr of st.tracks) for (const c of tr.clips) {
    const s = c.__saved ?? {};
    if (s.effects) c.effects = s.effects; if (s.grade) c.grade = s.grade;
    if (s.chroma) c.chroma = s.chroma; if (s.frame) c.frame = s.frame;
    delete c.__saved;
  }
  // 快速预览（拖动中） vs 全质量
  const clip2 = st.tracks.flatMap((t) => t.clips).find((c) => c.kind === 'video');
  const bak = { effects: clip2.effects, grade: clip2.grade, chroma: clip2.chroma };
  clip2.grade = { curves: { master: [{ x: 0, y: 0 }, { x: 0.5, y: 0.6 }, { x: 1, y: 1 }] } };
  clip2.chroma = { on: true, color: '#00ff00', tol: 0.2 };
  api.setTime(clip2.start + 0.5);
  api.state.fastPreview = false;
  out['quality.draw'] = timeIt(() => api.draw(), 25);
  api.state.fastPreview = true;
  out['fast.draw'] = timeIt(() => api.draw(), 25);
  api.state.fastPreview = false;
  clip2.effects = bak.effects; clip2.grade = bak.grade; clip2.chroma = bak.chroma;

  out.activeClips = st.tracks.flatMap((t) => t.clips).filter((c) => 1.2 >= c.start && 1.2 < c.start + c.duration).length;
  return out;
})()

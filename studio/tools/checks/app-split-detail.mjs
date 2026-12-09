// 在临时工程里测切分：单次撤销、只切视频 vs 全部轨、右半段选中
export default async function driver(session, { evaluate, sleep }) {
  await session.send('Page.navigate', { url: 'http://127.0.0.1:7717/?bench=1#timeline/p-splittest' });
  for (let i = 0; i < 60; i += 1) {
    await sleep(300);
    const n = await evaluate(`document.querySelectorAll('.tl-clip').length`).catch(() => 0);
    if (n > 0) break;
  }
  await sleep(1500);
  const click = async (x, y, button = 'left') => {
    await session.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button, clickCount: 1 });
    await session.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button, clickCount: 1 });
  };
  const key = async (k, code, vk, modifiers = 0) => {
    await session.send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers });
    await session.send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers });
  };
  const counts = () => evaluate(`(() => { const p = window.__aiJian.state.project; return { video: p.tracks.find((t) => t.id === 't-v1').clips.length, text: p.tracks.find((t) => t.id === 't-text').clips.length, sel: window.__aiJian.state.selected?.clipId ?? null }; })()`);
  const splitAt = (label) => evaluate(`(() => {
    const r = document.querySelector('#tlRuler');
    const b = r.getBoundingClientRect();
    r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 420, clientY: b.top + 12, button: 2 }));
    return [...document.querySelectorAll('.tl-menu button')].map((x) => x.textContent);
  })()`).then(async (labels) => {
    const btn = await evaluate(`(() => { const b = [...document.querySelectorAll('.tl-menu button')].find((x) => x.textContent.includes(${JSON.stringify(label)})); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
    if (btn) { await click(btn.x, btn.y); await sleep(600); }
    return { labels, clicked: Boolean(btn) };
  });

  // 起点
  const start = await counts();
  // 放一个标记在某个视频片段中间
  const mk = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const v = p.tracks.find((t) => t.id === 't-v1');
    const clip = [...v.clips].sort((a, b) => a.start - b.start)[2];
    const t = Math.round((clip.start + clip.duration / 2) * 100) / 100;
    p.markers = [{ id: 'mk', t, label: '切点' }];
    window.__aiJian.renderAll();
    return { t, clipId: clip.id };
  })()`);
  await sleep(300);

  // 1) 只切视频
  const onlyVideo = await splitAt('只切视频');
  const afterVideo = await counts();
  await key('z', 'KeyZ', 90, 2);
  await sleep(400);
  const undoVideo = await counts();

  // 2) 全部轨（一次撤销应该全回来）
  const all = await splitAt('全部轨');
  const afterAll = await counts();
  await key('z', 'KeyZ', 90, 2);
  await sleep(400);
  const undoAll = await counts();

  // 3) 单选切分：S 键后选中右半段
  const sel = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const v = p.tracks.find((t) => t.id === 't-v1');
    const clip = [...v.clips].sort((a, b) => a.start - b.start)[2];
    window.__aiJian.state.selected = { trackId: v.id, clipId: clip.id };
    window.__aiJian.state.time = clip.start + clip.duration / 2;
    window.__aiJian.renderAll();
    return { id: clip.id, cut: Math.round((clip.start + clip.duration / 2) * 100) / 100 };
  })()`);
  await key('s', 'KeyS', 83);
  await sleep(500);
  const afterS = await evaluate(`(() => {
    const p = window.__aiJian.state.project;
    const s = window.__aiJian.state.selected;
    const clip = p.tracks.flatMap((t) => t.clips).find((c) => c.id === s?.clipId);
    return { start: Math.round(clip.start * 100) / 100, dur: Math.round(clip.duration * 100) / 100, rightHalf: Math.abs(clip.start - ${sel.cut}) < 0.02 };
  })()`);
  await key('z', 'KeyZ', 90, 2);
  await sleep(400);
  const end = await counts();
  return { start, mk, onlyVideo: onlyVideo.clicked, afterVideo, undoVideo, all: all.clicked, afterAll, undoAll, sel, afterS, end };
}

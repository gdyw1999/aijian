// 录屏驱动：连 ai剪 的调试端口，按 SCENE 跑一段可视化操作
const DP = Number(process.env.REC_PORT || 9455);
const SCENE = process.env.SCENE || 'timeline';
const SRC = process.env.SRC || 'E:\\ai剪辑\\promo\\素材\\_src-shots.mp4';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const list = await (await fetch(`http://127.0.0.1:${DP}/json/list`)).json();
const target = list.find((t) => t.type === 'page');
if (!target) { console.error('no page'); process.exit(1); }

const ws = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { ok, bad } = pending.get(m.id);
    pending.delete(m.id);
    if (m.error) bad(new Error(m.error.message)); else ok(m.result);
  }
};
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
const send = (method, params = {}) => new Promise((ok, bad) => {
  id += 1; const my = id;
  pending.set(my, { ok, bad });
  ws.send(JSON.stringify({ id: my, method, params }));
});
const ev = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: 120000 });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
};
await send('Runtime.enable');

const goEditor = async () => {
  for (let i = 0; i < 120; i += 1) {
    await sleep(400);
    const ok = await ev(`(() => { const v = document.querySelector('#view-timeline'); return Boolean(v && !v.hidden && document.querySelectorAll('#tlTracks .tl-track').length); })()`).catch(() => false);
    if (ok) return true;
  }
  return false;
};

const home = async () => {
  await ev(`location.hash = '#home'; location.reload();`).catch(() => {});
  for (let i = 0; i < 80; i += 1) {
    await sleep(300);
    if (await ev(`Boolean(window.__home)`).catch(() => false)) break;
  }
  await sleep(800);
};

if (SCENE === 'timeline') {
  // 打开一个已有片段多的工程 → 切开 → 加字幕 → 播放
  const list = await ev(`fetch('/api/projects').then(r => r.json())`);
  const pick = (list.projects ?? []).filter((p) => p.clips >= 2).sort((a, b) => b.clips - a.clips)[0]
    ?? (list.projects ?? [])[0];
  if (!pick) { console.error('没有可用工程'); process.exit(4); }
  await ev(`location.hash = ${JSON.stringify('#timeline/' + pick.id)}; location.reload();`).catch(() => {});
  if (!await goEditor()) { console.error('editor not ready'); process.exit(2); }
  await sleep(1200);

  // 选中第一个片段
  await ev(`(() => { const c = document.querySelector('.tl-clip'); if (c) c.dispatchEvent(new MouseEvent('click', { bubbles: true })); })()`);
  await sleep(800);

  // 剃刀模式，切一刀
  await ev(`document.querySelector('#tlBlade')?.click()`);
  await sleep(500);
  await ev(`(() => {
    const c = document.querySelector('.tl-clip');
    if (!c) return;
    const r = c.getBoundingClientRect();
    const o = { bubbles: true, clientX: r.left + r.width * 0.5, clientY: r.top + r.height / 2 };
    c.dispatchEvent(new MouseEvent('mousedown', o));
    c.dispatchEvent(new MouseEvent('mouseup', o));
  })()`);
  await sleep(1000);
  await ev(`document.querySelector('#tlBlade')?.click()`);
  await sleep(400);

  // 加字幕
  await ev(`fetch('/api/editor/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: location.hash.split('/').pop(), ops: [{ name: 'add_caption', params: { text: 'ai剪 · 一句字幕', start: 0.8, duration: 4 } }] }) }).then(r => r.json())`);
  await sleep(1300);
  await ev(`location.reload()`).catch(() => {});
  await goEditor();
  await sleep(1200);

  // 播放
  await ev(`document.querySelector('#tlPlay')?.click()`);
  await sleep(4500);
  await ev(`document.querySelector('#tlPlay')?.click()`);
  await sleep(600);
  console.log('timeline done', pick.id, 'clips', pick.clips);
}

if (SCENE === 'reference') {
  await home();
  await ev(`document.querySelector('#hsReference').click()`);
  await sleep(1600);
  await ev(`(() => { const el = document.querySelector('#refPath'); el.value = ${JSON.stringify(SRC)}; el.dispatchEvent(new Event('input')); el.focus(); })()`);
  await sleep(1800);          // 让输入框里的路径停留一会
  await ev(`document.querySelector('#refTimeline2').click()`);
  await goEditor();
  await sleep(3500);          // 时间线铺满后停一会
  console.log('reference done');
}

if (SCENE === 'autosplit') {
  await home();
  const r = await ev(`fetch('/api/reference/timeline', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: ${JSON.stringify(SRC)}, name: '按镜头切成六段' }) }).then(r => r.json())`);
  if (!r?.id) { console.error('no id', JSON.stringify(r)); process.exit(3); }
  await sleep(800);
  await ev(`location.hash = ${JSON.stringify('#timeline/' + r.id)}`);
  await ev(`location.reload()`);
  await goEditor();
  await sleep(4000);
  console.log('autosplit done', r.id, 'clips', r.clips);
}

ws.close();

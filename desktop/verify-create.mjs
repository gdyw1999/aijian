// 验收安装版的「开始创作」分支 + 导航文案
import { writeFileSync } from 'node:fs';

const DP = Number(process.argv[2] ?? 9333);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function listTargets() {
  const res = await fetch(`http://127.0.0.1:${DP}/json/list`);
  return res.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve: ok, reject: bad } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) bad(new Error(msg.error.message)); else ok(msg.result);
      }
    };
    ws.onerror = (e) => reject(new Error(`ws: ${e?.message ?? ''}`));
    ws.onopen = () => resolve({
      send(method, params = {}) {
        id += 1;
        const my = id;
        return new Promise((ok, bad) => {
          pending.set(my, { resolve: ok, reject: bad });
          ws.send(JSON.stringify({ id: my, method, params }));
        });
      },
      close: () => ws.close(),
    });
  });
}

let target = null;
for (let i = 0; i < 100; i += 1) {
  try {
    const list = await listTargets();
    target = list.find((t) => t.type === 'page' && t.url.includes('127.0.0.1'));
    if (target) break;
  } catch { /* 还没起来 */ }
  await sleep(500);
}
if (!target) { console.error('连不上调试端口'); process.exit(1); }

const session = await connect(target.webSocketDebuggerUrl);
const evaluate = async (expression) => {
  const r = await session.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 60000 });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
};
await session.send('Runtime.enable');
await session.send('Page.enable');
await sleep(2000);

const out = {};
out.nav = await evaluate(`[...document.querySelectorAll('.hs-nav-btn span')].map(s => s.textContent)`);

await evaluate(`document.querySelector('#hsCreate').click()`);
await sleep(500);
out.dialog = await evaluate(`(() => {
  const d = document.querySelector('#hsCreateDialog');
  return { open: Boolean(d?.open), choices: [...document.querySelectorAll('#hsCreateDialog .hs-choice b')].map((b) => b.textContent) };
})()`);
const shot = await session.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('docs/packaged-create.png', Buffer.from(shot.data, 'base64'));

await evaluate(`document.querySelector('#hsPickBlank').click()`);
let editor = null;
for (let i = 0; i < 100; i += 1) {
  await sleep(400);
  try {
    editor = await evaluate(`(() => {
      const v = document.querySelector('#view-timeline');
      if (!v || v.hidden) return null;
      return { hash: location.hash, tracks: document.querySelectorAll('#tlTracks .tl-track').length, name: document.querySelector('#tlName')?.value ?? '' };
    })()`);
  } catch { /* 导航中 */ }
  if (editor && editor.tracks > 0) break;
}
out.editor = editor;
const shot2 = await session.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('docs/packaged-blank.png', Buffer.from(shot2.data, 'base64'));

// 撤销常驻 + 编辑工具能收能展 + 工具条可滚
out.toolbar = await evaluate(`(() => {
  const undo = document.querySelector('#tlUndo');
  const more = document.querySelector('#tlMore');
  const visible = undo ? getComputedStyle(undo).display !== 'none' : false;
  more.click();
  const on = document.body.classList.contains('tools-on');
  const bar = document.querySelector('.tl-transport');
  const scrollable = bar.scrollWidth > bar.clientWidth + 2;
  more.click();
  const off = !document.body.classList.contains('tools-on');
  return { undoVisible: visible, on, off, scrollable };
})()`);

// 回首页删掉刚建的工程
await evaluate(`location.hash = '#home'; location.reload();`);
await sleep(2500);
for (let i = 0; i < 60; i += 1) {
  if (await evaluate(`Boolean(window.__home)`)) break;
  await sleep(200);
}
await sleep(500);
out.deleted = await evaluate(`(async () => {
  window.confirm = () => true;
  const before = document.querySelectorAll('.hs-project').length;
  const cards = [...document.querySelectorAll('.hs-project')];
  const card = cards.find((c) => (c.querySelector('b')?.textContent ?? '') === '未命名工程');
  const btn = card?.querySelector('.hs-project-del');
  btn?.click();
  await new Promise((r) => setTimeout(r, 900));
  return { before, ok: Boolean(btn), after: document.querySelectorAll('.hs-project').length };
})()`);
console.log(JSON.stringify(out, null, 1));
session.close();

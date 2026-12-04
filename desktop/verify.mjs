// 验收打包版：连到已启动的 aiJian.exe（带 --remote-debugging-port=9333），
// 检查首页/剪辑台能不能正常出来，并截图。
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
for (let i = 0; i < 120; i += 1) {
  try {
    const list = await listTargets();
    target = list.find((t) => t.type === 'page' && t.url.includes('127.0.0.1'));
    if (target) break;
  } catch { /* 还没起来 */ }
  await sleep(500);
}
if (!target) {
  console.error('连不上打包版的调试端口');
  process.exit(1);
}
console.log('page:', target.url);

const session = await connect(target.webSocketDebuggerUrl);
const evaluate = async (expression) => {
  const r = await session.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 60000 });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
};

await session.send('Runtime.enable');
await session.send('Page.enable');
await sleep(2500);

const home = await evaluate(`(() => ({
  origin: location.origin,
  onHome: document.body.classList.contains('on-home'),
  shell: !document.querySelector('#homeShell')?.hidden,
  create: Boolean(document.querySelector('#hsCreate')),
  recent: document.querySelectorAll('.hs-project').length,
  topbar: getComputedStyle(document.querySelector('.topbar')).display,
}))()`);
console.log('home:', JSON.stringify(home));

let shot = await session.send('Page.captureScreenshot', { format: 'png' });
writeFileSync('docs/packaged-home.png', Buffer.from(shot.data, 'base64'));

// 参考片入口：卡片点了要能进参考片视图
const out2 = {};
await evaluate(`document.querySelector('#hsReference')?.click()`);
await sleep(700);
out2.reference = await evaluate(`(() => ({
  card: Boolean(document.querySelector('#hsReference')),
  visible: !document.querySelector('#view-reference')?.hidden,
  homeHidden: document.querySelector('#homeShell')?.hidden,
  timelineBtn: document.querySelector('#refTimeline2')?.textContent ?? null,
}))()`);
await evaluate(`window.__home?.showView?.('home')`);
await sleep(500);

// 检查更新：没有更新源时要老实说，而不是「已是最新版」
await evaluate(`document.querySelector('#hsCheckUpdate')?.click()`);
await sleep(900);
out2.update = await evaluate(`(() => ({
  open: document.querySelector('#hsUpdateDialog')?.open ?? false,
  title: document.querySelector('#hsUpdateTitle')?.textContent ?? '',
  body: (document.querySelector('#hsUpdateBody')?.textContent ?? '').slice(0, 80),
}))()`);
await evaluate(`document.querySelector('#hsUpdateClose')?.click()`);
await sleep(300);
console.log('features:', JSON.stringify(out2));

// 打开第一个工程，确认时间线画得出来
const opened = await evaluate(`(() => {
  const card = document.querySelector('.hs-project');
  if (!card) return { ok: false, reason: '没有历史工程' };
  card.click();
  return { ok: true };
})()`);

let editor = null;
if (opened.ok) {
  for (let i = 0; i < 80; i += 1) {
    await sleep(250);
    editor = await evaluate(`(() => {
      const view = document.querySelector('#view-timeline');
      if (!view || view.hidden) return null;
      return {
        tracks: document.querySelectorAll('#tlTracks .tl-track').length,
        clips: document.querySelectorAll('.tl-clip').length,
        name: document.querySelector('#tlName')?.value ?? '',
      };
    })()`);
    if (editor && editor.tracks > 0) break;
  }
  await sleep(800);
  shot = await session.send('Page.captureScreenshot', { format: 'png' });
  writeFileSync('docs/packaged-editor.png', Buffer.from(shot.data, 'base64'));
}
console.log('editor:', JSON.stringify(editor));
session.close();

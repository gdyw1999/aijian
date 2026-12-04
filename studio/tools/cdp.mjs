// 用 CDP 驱动无头 Chrome 量真实耗时（虚拟时间会把 performance.now 归零）
import { spawn } from 'node:child_process';

const CHROME = 'C:\\Users\\QL0423\\AppData\\Local\\ms-playwright\\chromium_headless_shell-1228\\chrome-headless-shell-win64\\chrome-headless-shell.exe';
const PORT = 9333;
const PAGE = process.argv[2] ?? 'http://127.0.0.1:7717/?bench=1#timeline/p-bench/c0';
const SCRIPT = process.argv[3] ?? '';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, opts) {
  const r = await fetch(url, opts);
  return r.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();
    ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve: res, reject: rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message)); else res(msg.result);
      }
    };
    ws.onerror = (e) => reject(new Error(`ws error ${e?.message ?? ''}`));
    ws.onopen = () => resolve({
      send(method, params = {}) {
        id += 1;
        const myId = id;
        return new Promise((res, rej) => {
          pending.set(myId, { resolve: res, reject: rej });
          ws.send(JSON.stringify({ id: myId, method, params }));
        });
      },
      close: () => ws.close(),
    });
  });
}

const evaluate = (session) => async (expression) => {
  const r = await session.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, timeout: 60000 });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result?.value;
};

const chrome = spawn(CHROME, [
  '--headless', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  `--remote-debugging-port=${PORT}`, '--window-size=1400,900',
  PAGE,
], { stdio: 'ignore', windowsHide: true });

let session;
try {
  // 等调试端口起来
  let target = null;
  for (let i = 0; i < 60; i += 1) {
    await sleep(250);
    try {
      const list = await fetchJson(`http://127.0.0.1:${PORT}/json/list`);
      target = list.find((t) => t.type === 'page' && t.webSocketDebuggerUrl);
      if (target) break;
    } catch { /* 还没起来 */ }
  }
  if (!target) throw new Error('连不上调试端口');

  session = await connect(target.webSocketDebuggerUrl);
  await session.send('Runtime.enable');
  await session.send('Page.enable');
  await sleep(2500);   // 给页面加载 + 加载工程的时间

  // 1) 驱动脚本模式：传 .mjs 文件，拿到 session 自己玩（可以发鼠标事件）
  if (SCRIPT.endsWith('.mjs')) {
    const { pathToFileURL } = await import('node:url');
    const { resolve } = await import('node:path');
    const mod = await import(pathToFileURL(resolve(SCRIPT)).href);
    const driver = mod.default ?? mod.driver;
    if (typeof driver !== 'function') throw new Error(`${SCRIPT} 没有导出 driver 函数`);
    const out = await driver(session, { sleep, evaluate: evaluate(session) });
    console.log(JSON.stringify(out ?? null, null, 2));
  } else {
    const result = await session.send('Runtime.evaluate', {
      expression: SCRIPT,
      awaitPromise: true,
      returnByValue: true,
      timeout: 120000,
    });
    if (result.exceptionDetails) {
      console.error('页面报错:', result.exceptionDetails.text, result.exceptionDetails.exception?.description ?? '');
      process.exitCode = 1;
    } else {
      console.log(JSON.stringify(result.result?.value ?? null, null, 2));
    }
  }
} catch (e) {
  console.error('失败:', e.message);
  process.exitCode = 1;
} finally {
  session?.close();
  chrome.kill();
}


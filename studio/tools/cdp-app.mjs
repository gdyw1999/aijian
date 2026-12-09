// 连到真正在跑的 ai剪（Electron 窗口）走 CDP，而不是开一个 headless 浏览器
// 用法：node tools/cdp-app.mjs tools/checks/xxx.mjs [端口，默认 9222]
// 前提：aiJian.exe 启动时带 --remote-debugging-port=9222
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const port = Number(process.argv[3] ?? 9222);
const driverPath = resolve(process.argv[2] ?? '');
if (!process.argv[2]) {
  console.error('用法: node tools/cdp-app.mjs <driver.mjs> [port]');
  process.exit(1);
}

const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const page = list.find((t) => t.type === 'page');
if (!page) {
  console.error('没找到可调试的页面，确认 aiJian 是用 --remote-debugging-port 启动的');
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((res, rej) => {
  ws.addEventListener('open', res, { once: true });
  ws.addEventListener('error', rej, { once: true });
});

let nextId = 1;
const pending = new Map();
ws.addEventListener('message', (ev) => {
  let msg;
  try { msg = JSON.parse(ev.data); } catch { return; }
  if (msg.id && pending.has(msg.id)) {
    const { resolve: res, reject: rej } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) rej(new Error(msg.error.message));
    else res(msg.result);
  }
});

function send(method, params = {}) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    ws.send(JSON.stringify({ id, method, params }));
    setTimeout(() => {
      if (pending.has(id)) { pending.delete(id); reject(new Error(`CDP 超时: ${method}`)); }
    }, 20000);
  });
}

async function evaluate(expression) {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.exceptionDetails) {
    const msg = r.exceptionDetails.exception?.description ?? r.exceptionDetails.text ?? '页面报错';
    throw new Error('页面报错: ' + msg);
  }
  return r.result?.value;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const session = { send, evaluate };
const mod = await import(pathToFileURL(driverPath).href);
const out = await mod.default(session, { evaluate, sleep, send });
console.log(JSON.stringify(out, null, 2));
ws.close();

// ai剪 桌面壳：起本地服务 → 开窗口。服务用 Electron 自带的 Node 跑（ELECTRON_RUN_AS_NODE）。
const { app, BrowserWindow, Menu, dialog, shell, nativeTheme } = require('electron');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');

const PRODUCT = 'ai剪';
const PKG = require('./package.json');
app.setName(PRODUCT);
// 系统是浅色时，原生标题栏和窗口边框会是白的，跟深色界面割裂
nativeTheme.themeSource = 'dark';

const isPackaged = app.isPackaged;
// 打包后 studio 在 resources/studio；开发时在 ../studio
const studioDir = isPackaged
  ? path.join(process.resourcesPath, 'studio')
  : path.resolve(__dirname, '..', 'studio');

// 便携版把数据放在 exe 旁边；安装版放 %APPDATA%\ai剪
const dataHome = process.env.PORTABLE_EXECUTABLE_DIR
  ? path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'ai剪数据')
  : app.getPath('userData');

const stateFile = path.join(app.getPath('userData'), 'window.json');
const logFile = path.join(app.getPath('userData'), 'server.log');

let serverProc = null;
let win = null;
let baseUrl = '';
let quitting = false;
let serverLog = '';

// ── 小工具 ─────────────────────────────────────────────
function pickPort(start) {
  return new Promise((resolve, reject) => {
    const attempt = (p) => {
      if (p > start + 30) return reject(new Error('没有可用端口'));
      const srv = http.createServer();
      srv.once('error', () => attempt(p + 1));
      srv.once('listening', () => srv.close(() => resolve(p)));
      srv.listen(p, '127.0.0.1');
    };
    attempt(start);
  });
}

function ping(url) {
  return new Promise((resolve) => {
    const req = http.get(url, (res) => { res.resume(); resolve(res.statusCode === 200); });
    req.on('error', () => resolve(false));
    req.setTimeout(1200, () => { req.destroy(); resolve(false); });
  });
}

async function waitUntilReady(url, tries = 150) {
  for (let i = 0; i < tries; i += 1) {
    if (await ping(url)) return true;
    if (serverProc && serverProc.exitCode !== null) return false;
    await new Promise((r) => setTimeout(r, 200));
  }
  return false;
}

function readWindowState() {
  try {
    const s = JSON.parse(fs.readFileSync(stateFile, 'utf8'));
    if (Number.isFinite(s.width) && Number.isFinite(s.height)) return s;
  } catch { /* 第一次运行没有状态文件 */ }
  return { width: 1440, height: 900 };
}

function saveWindowState() {
  if (!win || win.isDestroyed()) return;
  try { fs.writeFileSync(stateFile, JSON.stringify(win.getBounds()), 'utf8'); } catch { /* 忽略 */ }
}

function stopServer() {
  if (!serverProc || serverProc.exitCode !== null) return;
  const pid = serverProc.pid;
  try {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    } else {
      serverProc.kill('SIGTERM');
    }
  } catch { /* 已经没了 */ }
  serverProc = null;
}

// ── 服务 ───────────────────────────────────────────────
function spawnServer(port) {
  const env = {
    ...process.env,
    ELECTRON_RUN_AS_NODE: '1',
    PORT: String(port),
    AIJIAN_HOME: dataHome,
  };
  const proc = spawn(process.execPath, [path.join(studioDir, 'server.mjs')], {
    cwd: studioDir,
    env,
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  try { fs.writeFileSync(logFile, `--- ${new Date().toISOString()} port=${port} ---\n`); } catch { /* 忽略 */ }
  const collect = (buf) => {
    const s = buf.toString();
    serverLog = (serverLog + s).slice(-6000);
    try { fs.appendFileSync(logFile, s); } catch { /* 忽略 */ }
  };
  proc.stdout.on('data', collect);
  proc.stderr.on('data', collect);
  proc.on('exit', (code) => {
    if (quitting) return;
    if (win && !win.isDestroyed()) {
      dialog.showMessageBox(win, {
        type: 'error',
        title: '本地服务退出了',
        message: `ai剪 的本地服务意外退出（代码 ${code}）。`,
        detail: serverLog.slice(-1500) || '没有更多信息。',
        buttons: ['重启软件', '退出'],
        defaultId: 0,
      }).then(({ response }) => {
        if (response === 0) { app.relaunch(); }
        quitting = true;
        app.quit();
      });
    }
  });
  return proc;
}

// ── 窗口 ───────────────────────────────────────────────
function buildMenu() {
  const template = [
    {
      label: '文件',
      submenu: [
        { label: '打开数据文件夹', click: () => shell.openPath(dataHome) },
        { type: 'separator' },
        { label: '退出', role: 'quit' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { label: '重新加载', role: 'reload' },
        { label: '实际大小', role: 'resetZoom' },
        { label: '放大', role: 'zoomIn' },
        { label: '缩小', role: 'zoomOut' },
        { type: 'separator' },
        { label: '全屏', role: 'togglefullscreen' },
        ...(isPackaged ? [] : [{ label: '开发者工具', role: 'toggleDevTools' }]),
      ],
    },
    {
      label: '帮助',
      submenu: [
        {
          label: `关于 ${PRODUCT}`,
          click: () => dialog.showMessageBox(win, {
            type: 'info',
            title: `关于 ${PRODUCT}`,
            message: `${PRODUCT} ${PKG.version}`,
            detail: `本地运行，素材不出机器。\n数据目录：${dataHome}`,
            buttons: ['好'],
          }),
        },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow() {
  const st = readWindowState();
  win = new BrowserWindow({
    width: st.width,
    height: st.height,
    x: st.x,
    y: st.y,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    backgroundColor: '#0b0b12',
    title: PRODUCT,
    autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // 拖进来的文件要拿真实路径（Electron 32+ 只能走 webUtils），见 preload.js
      preload: path.join(__dirname, 'preload.js'),
    },
  });

  win.once('ready-to-show', () => { win.show(); });
  win.on('close', saveWindowState);
  win.on('closed', () => { win = null; });

  // 站外链接一律交给系统浏览器，窗口本身不许跳走
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(baseUrl)) {
      e.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });

  win.loadURL(`${baseUrl}/#home`);
}

// ── 启动 ───────────────────────────────────────────────
async function boot() {
  if (!fs.existsSync(path.join(studioDir, 'server.mjs'))) {
    dialog.showErrorBox('文件缺失', `找不到本地服务：\n${studioDir}\\server.mjs\n\n安装可能不完整，请重新安装。`);
    app.quit();
    return;
  }
  fs.mkdirSync(dataHome, { recursive: true });

  buildMenu();

  let port;
  try {
    port = await pickPort(7717);
  } catch (e) {
    dialog.showErrorBox('启动失败', e.message);
    app.quit();
    return;
  }

  baseUrl = `http://127.0.0.1:${port}`;
  serverProc = spawnServer(port);

  const ready = await waitUntilReady(`${baseUrl}/`);
  if (!ready) {
    dialog.showErrorBox('本地服务没起来', (serverLog || '服务在启动阶段退出，没有输出。').slice(-1800));
    stopServer();
    app.quit();
    return;
  }

  createWindow();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });

  app.whenReady().then(boot);

  app.on('window-all-closed', () => {
    quitting = true;
    stopServer();
    app.quit();
  });

  app.on('before-quit', () => {
    quitting = true;
    stopServer();
  });
}

// 统一的路径解析：开发时是 E:\ai剪辑\studio，打包后是 <安装目录>\resources\studio。
// 所有模块都从这里拿路径，不要再写死盘符。
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));

/** studio/ 目录：代码、web、assets、.runtime 都在里面（打包后只读也能跑） */
export const STUDIO_DIR = resolve(HERE, '..');

/** 数据根目录：projects / exports。默认是 studio 的上一级；Electron 可传 AIJIAN_HOME 改到用户目录 */
export const APP_ROOT = process.env.AIJIAN_HOME ? resolve(process.env.AIJIAN_HOME) : dirname(STUDIO_DIR);

export const RUNTIME_DIR = join(STUDIO_DIR, '.runtime');
export const PROJECT_ROOT = join(APP_ROOT, 'projects');
export const EXPORT_ROOT = join(APP_ROOT, 'exports');

export const JOBS_DIR = join(RUNTIME_DIR, 'jobs');
export const THUMBS_DIR = join(RUNTIME_DIR, 'thumbs');
export const IMPORT_DIR = join(RUNTIME_DIR, 'imports');
export const PROXIES_DIR = join(RUNTIME_DIR, 'proxies');
export const VERSIONS_DIR = join(RUNTIME_DIR, 'versions');
export const MASKS_DIR = join(RUNTIME_DIR, 'masks');
export const ASR_RUNTIME_DIR = join(RUNTIME_DIR, 'asr');
export const AUDIO_RUNTIME_DIR = join(RUNTIME_DIR, 'audio');
export const WHISPER_MODELS_DIR = join(RUNTIME_DIR, 'whisper-models');
export const TEMPLATES_DIR = join(APP_ROOT, '.runtime', 'templates');
export const WORK_DIR = join(STUDIO_DIR, '.work');

export const LIBRARY_DIR = join(STUDIO_DIR, 'assets', 'library');
export const PRESETS_DIR = join(STUDIO_DIR, 'presets');
export const LUTS_DIR = join(STUDIO_DIR, 'luts');
export const BIN_DIR = join(STUDIO_DIR, 'bin');

/** 随包的 ffmpeg / ffprobe 优先；找不到再退回开发机上的阿杜工具链，最后交给 PATH */
const ADUDIR_TOOLCHAIN = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64';

function firstFile(candidates) {
  for (const p of candidates) if (p && existsSync(p)) return p;
  return null;
}

export const FFMPEG = firstFile([
  process.env.AIJIAN_FFMPEG,
  join(BIN_DIR, 'ffmpeg.exe'),
  join(ADUDIR_TOOLCHAIN, 'ffmpeg', 'bin', 'ffmpeg.exe'),
]) ?? 'ffmpeg';

export const FFPROBE = firstFile([
  process.env.AIJIAN_FFPROBE,
  join(BIN_DIR, 'ffprobe.exe'),
  join(ADUDIR_TOOLCHAIN, 'ffmpeg', 'bin', 'ffprobe.exe'),
]) ?? 'ffprobe';

/** 有些模块要的是「目录 + 自己拼 ffprobe.exe」 */
export const FFMPEG_BIN_DIR = dirname(FFPROBE);

/** 跑模板内置 helper 用的 node：打包后就是 Electron 自己（ELECTRON_RUN_AS_NODE） */
export const NODE_EXE = process.env.AIJIAN_NODE_EXE || process.execPath;
export const NODE_BIN = dirname(NODE_EXE);
export const NPM_BIN = process.env.AIJIAN_NPM_BIN
  || firstFile([join(dirname(process.execPath), 'npm.cmd')])
  || 'C:\\Users\\QL0423\\AppData\\Local\\ADuDir\\npm-runtime\\bin';

/** 阿杜导演的数据目录：模板工坊会去这里找 .motion（找不到就当没有） */
export const ADUDIR_HOME = process.env.ADUDIR_HOME
  || 'C:\\Users\\QL0423\\AppData\\Local\\ADuDir';
export const ADUDIR_TEMPLATES = join(ADUDIR_HOME, 'home-v2', 'templates');

export const USER_DOWNLOADS = process.env.USERPROFILE
  ? join(process.env.USERPROFILE, 'Downloads')
  : 'C:\\Users\\QL0423\\Downloads';
export const EXTRA_DOWNLOADS = 'E:\\_Downloads';

/** 语音识别与节拍用的 python 解释器 */
export const AUDIO_PY = join(AUDIO_RUNTIME_DIR, 'Scripts', 'python.exe');
export const ASR_PY = join(ASR_RUNTIME_DIR, 'Scripts', 'python.exe');

/** 版本号只认 studio/version.json，别再各处写死 */
function readVersion() {
  try {
    const v = JSON.parse(readFileSync(join(STUDIO_DIR, 'version.json'), 'utf8'));
    return String(v.version ?? '0.0.0');
  } catch {
    return '0.0.0';
  }
}

/** 界面上给用户看的「本机路径」，由 /api/state 的 paths 字段交给前端 */
export const ENV_INFO = {
  studioDir: STUDIO_DIR,
  appRoot: APP_ROOT,
  mcpServer: join(STUDIO_DIR, 'mcp-server.mjs'),
  nodeExe: NODE_EXE,
  ffmpeg: FFMPEG,
  /** electron：命令行要用 ELECTRON_RUN_AS_NODE；node：普通 node 脚本 */
  runtime: process.versions.electron ? 'electron' : 'node',
  version: readVersion(),
};

/** 阿杜导演的 MCP 入口：开发机上用它的助手网关；打包后没有就退回不连 */
export const ADUDIR_MCP = process.env.ADUDIR_MCP
  || join(ADUDIR_HOME, 'assistant-gateway', 'bin', 'adudir-mcp.cmd');

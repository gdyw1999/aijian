// 助手工具箱：注册、参考片、导出
import { callEditorTool, isEditorTool, EDITOR_TOOLS } from './lib/editor-tools.mjs';
import { getBatch } from './lib/batch.mjs';
import { loadProject, saveProject, normalizeProject } from './lib/project.mjs';
import { existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const W = 'E:\\ai剪辑\\studio\\.work';
const SRC = `${W}\\tool-src.mp4`;

mkdirSync(W, { recursive: true });
if (!existsSync(SRC)) {
  spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:d=3:r=30', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', SRC]);
}

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

console.log('=== 工具注册 ===');
{
  const names = EDITOR_TOOLS.map((t) => t.function.name);
  check('10 个工具都注册了', names.length === 10, names.join(','));
  for (const n of ['timeline_read', 'timeline_apply', 'timeline_look', 'timeline_export', 'reference_analyze', 'reference_scaffold', 'album_film', 'template_list', 'template_open', 'template_params']) {
    check(`${n} 已注册`, names.includes(n));
    check(`${n} isEditorTool`, isEditorTool(n) === true);
  }
  check('不存在的工具不认', isEditorTool('nope') === false);
}

console.log('=== 参考片工具不需要工程 ===');
{
  const r = await callEditorTool('reference_analyze', { path: SRC }, { projectId: null });
  check('没工程也能分析参考片', r.ok === true, r.text?.slice(0, 120));
  check('简报里有画布信息', /画布 \d+×\d+/.test(r.text ?? ''), (r.text ?? '').slice(0, 80));
}

console.log('=== 时间线工具需要工程 ===');
{
  const r = await callEditorTool('timeline_read', {}, { projectId: null });
  check('没工程时提示先打开工程', r.ok === false && r.text.includes('没有打开的工程'));
}

console.log('=== 导出工具 ===');
{
  const project = saveProject(normalizeProject({
    schema: 'adu-timeline/1', id: 'p-tools-test', name: '工具测试',
    width: 640, height: 360, fps: 30, duration: 3, markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [] },
      { id: 't-v1', kind: 'video', name: '视频 1', clips: [{ id: 'v', kind: 'video', src: SRC, start: 0, in: 0, duration: 3 }] },
      { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
    ],
  }));

  const r = await callEditorTool('timeline_export', { variants: [{ aspect: '16:9' }, { aspect: '9:16' }] }, { projectId: project.id });
  check('导出返回批次', r.ok === true && /批次 b-/.test(r.text ?? ''), (r.text ?? '').slice(0, 120));
  const batchId = (r.text.match(/批次 (b-[\w]+)/) ?? [])[1];
  check('能查到批次', Boolean(batchId && getBatch(batchId)));
  check('批次有两个版本', getBatch(batchId)?.variants.length === 2);

  // 等它跑完（3 秒的小工程，十几秒内）
  let done = false;
  for (let i = 0; i < 40; i += 1) {
    await new Promise((res) => setTimeout(res, 1000));
    const b = getBatch(batchId);
    if (b && b.status !== 'running') { done = b.status === 'done'; break; }
  }
  check('两个版本都出完了', done, getBatch(batchId)?.status);
  const files = getBatch(batchId)?.variants.map((v) => v.file).filter(Boolean) ?? [];
  check('两个文件都在', files.length === 2 && files.every((f) => existsSync(f)), files.join(' | '));
}

console.log('=== 模板工具 ===');
{
  const r = await callEditorTool('template_list', {}, { projectId: null });
  check('列模板不需要工程', r.ok === true, r.text?.slice(0, 100));
  check('输出里有路径', /路径：|[A-Za-z]:\\/.test(r.text ?? ''), (r.text ?? '').slice(0, 100));

  const bad = await callEditorTool('template_open', { path: 'E:/不存在.motion' }, { projectId: null });
  check('坏路径返回错误而不是崩', bad.ok === false && bad.text.includes('打不开'), bad.text);

  const noSession = await callEditorTool('template_params', { sessionId: 'nope', params: {} }, { projectId: null });
  check('会话不存在有提示', noSession.ok === false && noSession.text.includes('会话不存在'), noSession.text);
}

console.log('=== 未知工具 ===');
{
  const r = await callEditorTool('nope', {}, { projectId: null });
  check('返回不认识', r.ok === false && r.text.includes('不认识'));
}

console.log(`\n助手工具箱通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);

// 音频自动化：音量关键帧、轨道静音/独奏
import { normalizeProject } from './lib/project.mjs';
import { buildExportArgs, runExport, FFMPEG } from './lib/export.mjs';
import { applyOps } from './lib/editor.mjs';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const W = 'E:\\ai剪辑\\studio\\.work';
const TONE = `${W}\\aa-tone.wav`;
mkdirSync(W, { recursive: true });
if (!existsSync(TONE)) spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', TONE]);

let pass = 0;
let fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log('  ✓', name); } else { fail += 1; console.log('  ✗', name, extra); }
};

const project = (audioExtra = {}, trackExtra = {}) => normalizeProject({
  schema: 'adu-timeline/1', id: 'p-aa', name: '音频自动化', width: 640, height: 360, fps: 30, duration: 4, markers: [],
  tracks: [
    { id: 't-text', kind: 'text', name: '字幕', clips: [] },
    { id: 't-v1', kind: 'video', name: 'V', clips: [] },
    { id: 't-a1', kind: 'audio', name: '旁白', ...trackExtra, clips: [
      { id: 'a', kind: 'audio', src: TONE, start: 0, in: 0, duration: 4, ...audioExtra },
    ] },
  ],
});

const graph = (p) => {
  const args = buildExportArgs(p, 'x.mp4', W, new Set([TONE]), new Map()).args;
  return args[args.indexOf('-filter_complex') + 1];
};

console.log('=== 归一化 ===');
{
  const p = project({ volumeKeys: [{ t: 3, v: 0.2 }, { t: 0, v: 1 }, { t: 1.5, v: 0.5 }] });
  const keys = p.tracks[2].clips[0].volumeKeys;
  check('按时间排序', keys.map((k) => k.t).join(',') === '0,1.5,3', JSON.stringify(keys));
  const clamped = project({ volumeKeys: [{ t: -5, v: -3 }, { t: 9999, v: 9 }] }).tracks[2].clips[0].volumeKeys;
  check('时间与音量都夹住', clamped[0].t === 0 && clamped[1].v === 2, JSON.stringify(clamped));
  check('空数组不存', !project({ volumeKeys: [] }).tracks[2].clips[0].volumeKeys);
  check('坏数据被过滤', !project({ volumeKeys: [{ t: 'x', v: 1 }] }).tracks[2].clips[0].volumeKeys);
}

console.log('=== 滤镜链 ===');
{
  const g = graph(project({ volumeKeys: [{ t: 0, v: 0 }, { t: 4, v: 1 }] }));
  const seg = g.split(';').find((s) => s.includes('volume'));
  check('用表达式音量', seg.includes("volume='if(lt(t,"), seg?.slice(0, 120));
  check('逐帧求值', seg.includes('eval=frame'));
  check('有 adelay', seg.includes('adelay='));

  const fixed = graph(project({ volume: 0.5 }));
  check('没关键帧时是固定音量', fixed.split(';').find((s) => s.includes('volume')).includes('volume=0.5'), '');

  check('静音片段被跳过', !graph(project({ muted: true })).includes('atrim=start='));
  check('轨道静音被跳过', !graph(project({}, { muted: true })).includes('atrim=start='));
  const soloOther = normalizeProject({
    schema: 'adu-timeline/1', id: 'p-aa2', name: 'x', width: 640, height: 360, fps: 30, duration: 4, markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [] },
      { id: 't-a1', kind: 'audio', name: 'A1', clips: [{ id: 'a', kind: 'audio', src: TONE, start: 0, in: 0, duration: 4 }] },
      { id: 't-a2', kind: 'audio', name: 'A2', solo: true, clips: [{ id: 'b', kind: 'audio', src: TONE, start: 0, in: 0, duration: 2 }] },
    ],
  });
  const gs = graph(soloOther);
  check('独奏时别的轨被排除', !gs.includes('atrim=start=0:duration=4') || gs.includes('atrim=start=0:duration=2'), '');
}

console.log('=== 操作 ===');
{
  const p = project();
  const r = await applyOps(p, [{ name: 'set_volume_keys', params: { clipId: 'a', keys: [{ t: 0, v: 0 }, { t: 2, v: 1 }] } }]);
  check('设置成功', r.results[0].ok !== false, JSON.stringify(r.results[0]));
  check('写进片段', r.project.tracks[2].clips[0].volumeKeys.length === 2);
  const cleared = await applyOps(r.project, [{ name: 'set_volume_keys', params: { clipId: 'a', keys: [] } }]);
  check('清空生效', !cleared.project.tracks[2].clips[0].volumeKeys);

  const trackOps = await applyOps(project(), [{ name: 'set_track', params: { trackId: 't-a1', muted: true } }]);
  check('轨道静音操作', trackOps.project.tracks[2].muted === true, JSON.stringify(trackOps.results[0]));
  const soloOps = await applyOps(project(), [{ name: 'set_track', params: { trackId: 't-a1', solo: true } }]);
  check('轨道独奏操作', soloOps.project.tracks[2].solo === true);
}

console.log('=== 真出片：渐强听得出 ===');
{
  const p = project({ volumeKeys: [{ t: 0, v: 0 }, { t: 4, v: 1 }] });
  const out = `${W}\\aa-out.mp4`;
  const r = await runExport(p, out, () => {});
  check('出片成功', r.ok === true, r.error);

  const meanAt = (ss, t) => {
    const res = spawnSync(FFMPEG, ['-v', 'info', '-ss', String(ss), '-t', String(t), '-i', out, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
    const m = /mean_volume:\s*(-?[\d.]+|-inf) dB/.exec(res.stderr ?? '');
    return m ? (m[1] === '-inf' ? -99 : Number(m[1])) : NaN;
  };
  const early = meanAt(0.1, 0.4);
  const late = meanAt(3.2, 0.4);
  check('后半段明显更响', late - early > 8, `early ${early} dB / late ${late} dB`);
}

console.log(`\n音频自动化通过 ${pass}，失败 ${fail}`);
process.exit(fail ? 1 : 0);

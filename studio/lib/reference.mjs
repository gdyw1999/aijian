// 参考片分析的薄封装：把 tools/measure.mjs 的能力接进服务端
import { probe, cuts, sharp, events, ink } from '../tools/measure.mjs';

/** 一次跑完基础体检：元信息 + 切点判读 + 清晰带 */
export async function analyze(video, { at = [2, 5, 8] } = {}) {
  const info = await probe(video);
  const cut = await cuts(video);
  let bands = [];
  try {
    bands = await sharp(video, { at });
  } catch { /* 有的片子取不出帧，不致命 */ }

  const bandStable = bands.length > 1
    ? Math.max(...bands.map((b) => b.bandFraction?.[0] ?? 0)) - Math.min(...bands.map((b) => b.bandFraction?.[0] ?? 0))
    : null;

  return {
    video,
    probe: info,
    cuts: cut,
    sharp: bands,
    bandStable,
  };
}

/** 区域变化（带内 / 背景 / 任意 ROI） */
export async function regionChange(video, roi, { fps = 30, from, to, minMae = 8 } = {}) {
  return events(video, { roi, fps, from, to, minMae });
}

/** 量某个区域的字号 */
export async function inkBox(video, at, roi, threshold = 140) {
  return ink(video, { at, roi, threshold });
}

/** 把分析结果写成给人看的一段话，可以直接丢给对话里的助手 */
export function toBrief(result) {
  const p = result.probe ?? {};
  const fps = String(p.fpsRaw ?? p.fps ?? '');
  const fpsText = fps.endsWith('/1') ? `${Number(fps.split('/')[0])}fps` : `${fps}fps`;
  const lines = [
    '【参考片分析】',
    `画布 ${p.width}×${p.height} · ${fpsText} · ${p.duration?.toFixed(3)}s · ${p.frames ?? '?'} 帧`,
    `切点判读：${result.cuts?.verdict}（逐帧差异 中位 ${result.cuts?.frameDiff?.medianMae} / p95 ${result.cuts?.frameDiff?.p95Mae}）`,
  ];

  const bands = result.sharp ?? [];
  const stable = result.bandStable;
  if (bands.length) {
    // 稳定度阈值：>0.05 说明“清晰带”在这支片子里根本不存在，别硬套
    if (stable !== null && stable !== undefined && stable <= 0.05) {
      const first = bands[0];
      lines.push(`清晰带：${bands.map((b) => b.bandFraction?.map((v) => v.toFixed(3)).join('–')).join(' / ')}（峰值行 ${first.peakRow}，稳定度 ${stable.toFixed(3)}）`);
    } else {
      lines.push('清晰带：不适用（各时刻位置跳动，这款片子不是“固定焦点带”结构）');
    }
  }

  if (p.audio) lines.push(`音轨：${p.audio.codec} ${p.audio.sampleRate}Hz ${p.audio.channels}ch`);
  return lines.join('\n');
}

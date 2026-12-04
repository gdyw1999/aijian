// SRT 解析 / 生成（支持双语：第一行原文，第二行译文）
// 独立模块，方便直接在 Node 里做往返测试

const toSec = (h, m, s, ms) => Number(h) * 3600 + Number(m) * 60 + Number(s) + Number(String(ms).padEnd(3, '0')) / 1000;

export function parseSrt(text) {
  const clean = String(text).replace(/\r/g, '').replace(/^\uFEFF/, '');
  const cues = [];
  for (const block of clean.split(/\n{2,}/)) {
    const lines = block.split('\n').map((l) => l.trimEnd()).filter((l) => l.length);
    if (!lines.length) continue;
    const i = /^\d+$/.test(lines[0]) ? 1 : 0;
    const m = (lines[i] ?? '').match(/(\d+):(\d+):(\d+)[,.](\d+)\s*-+>\s*(\d+):(\d+):(\d+)[,.](\d+)/);
    if (!m) continue;
    const body = lines.slice(i + 1);
    if (!body.length) continue;
    cues.push({
      start: toSec(m[1], m[2], m[3], m[4]),
      end: toSec(m[5], m[6], m[7], m[8]),
      text: body[0].trim(),
      text2: body.slice(1).join(' ').trim(),
    });
  }
  return cues;
}

export function buildSrt(cues) {
  const p2 = (n) => String(n).padStart(2, '0');
  const ts = (t) => {
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const s = Math.floor(t % 60);
    const ms = Math.round((t - Math.floor(t)) * 1000);
    return `${p2(h)}:${p2(m)}:${p2(s)},${String(ms).padStart(3, '0')}`;
  };
  return cues
    .map((c, i) => {
      const body = c.text2 ? `${c.text}\n${c.text2}` : c.text;
      return `${i + 1}\n${ts(c.start)} --> ${ts(c.end)}\n${body}\n`;
    })
    .join('\n');
}

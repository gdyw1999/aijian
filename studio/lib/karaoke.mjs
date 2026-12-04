// 整句字幕 + 逐词高亮：生成 ASS（libass 负责排版和卡拉OK着色）
const CJK_FONT = 'Microsoft YaHei';

const pad2 = (n) => String(n).padStart(2, '0');
/** 秒 → ASS 时间 h:mm:ss.cc */
export function assTime(sec) {
  const t = Math.max(0, Number(sec) || 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = Math.floor(t % 60);
  const cs = Math.round((t - Math.floor(t)) * 100);
  return `${h}:${pad2(m)}:${pad2(s)}.${pad2(Math.min(99, cs))}`;
}

/** #rrggbb → ASS &H00BBGGRR */
export function assColor(hex, alpha = 0) {
  const h = String(hex ?? '#ffffff').replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) || 0;
  const g = parseInt(h.slice(2, 4), 16) || 0;
  const b = parseInt(h.slice(4, 6), 16) || 0;
  const a = Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, '0');
  return `&H${a}${pad2(b.toString(16))}${pad2(g.toString(16))}${pad2(r.toString(16))}`.toUpperCase();
}

/** 按字幕样式给出 ASS 的样式参数 */
function styleFor(key, size) {
  const esc = (n) => Math.max(0, Math.round(n));
  switch (key) {
    case 'box':
      return { fill: '#ffffff', highlight: '#ffd54a', border: 3, outline: esc(size * 0.3), box: '&H99000000', bold: true };
    case 'yellow':
      return { fill: '#ffe066', highlight: '#ffffff', border: 1, outline: esc(Math.max(3, size * 0.1)), box: '&H00000000', bold: true };
    case 'blue':
      return { fill: '#ffffff', highlight: '#ffd54a', border: 3, outline: esc(size * 0.3), box: '&H8AFF6B1E', bold: true };
    default:
      return { fill: '#ffffff', highlight: '#ffd54a', border: 1, outline: esc(Math.max(2, size * 0.07)), box: '&H00000000', bold: true };
  }
}

function escapeAss(text) {
  return String(text ?? '')
    .replace(/\\/g, '＼')
    .replace(/[{}]/g, (ch) => (ch === '{' ? '｛' : '｝'))
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

/**
 * 生成整段 ASS 文本（只有带词级时间的字幕会进来）
 * @returns {string} 没有卡拉OK字幕时返回空串
 */
export function buildAss(project) {
  const clips = [];
  for (const track of project?.tracks ?? []) {
    if (track.kind !== 'text') continue;
    for (const clip of track.clips ?? []) {
      if (!Array.isArray(clip.words) || clip.words.length < 2) continue;
      if (!String(clip.text ?? '').trim()) continue;
      clips.push(clip);
    }
  }
  if (!clips.length) return '';

  const W = project.width ?? 1920;
  const H = project.height ?? 1080;
  const styles = new Map();
  const lines = [];

  for (const clip of clips) {
    const styleKey = clip.style ?? project.captionStyle ?? 'plain';
    const size = Math.round((clip.size ?? 64) * (H / 1080));
    const name = `k-${styleKey}`;
    if (!styles.has(name)) styles.set(name, { key: styleKey, size });
    const st = styleFor(styleKey, size);

    // 词级文本按时间拼成卡拉OK标签
    let text = '';
    let cursor = 0;
    for (const w of clip.words) {
      const start = Math.max(cursor, Math.min(clip.duration, w.start));
      const end = Math.max(start, Math.min(clip.duration, w.end));
      const gap = Math.max(0, start - cursor);
      if (gap > 0) text += `{\\k${Math.round(gap * 100)}}`;
      text += `{\\k${Math.round((end - start) * 100)}}${escapeAss(w.text)}`;
      cursor = end;
    }
    if (cursor < clip.duration) text += `{\\k${Math.round((clip.duration - cursor) * 100)}}`;

    const y = Math.round((clip.y ?? 0.82) * H);
    const pos = `{\\an5\\pos(${Math.round(W / 2)},${y})}`;
    lines.push(`Dialogue: 0,${assTime(clip.start)},${assTime(clip.start + clip.duration)},${name},,0,0,0,,${pos}${text}`);
    styles.get(name).sample = st;
  }

  const header = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  ];
  for (const [name, info] of styles) {
    const st = styleFor(info.key, info.size);
    // 卡拉OK：已读到的词用 PrimaryColour（高亮），没读到的用 SecondaryColour（底色）
    header.push([
      `Style: ${name}`,
      CJK_FONT,
      info.size,
      assColor(st.highlight),
      assColor(st.fill),
      st.box,
      '&H00000000',
      st.bold ? -1 : 0,
      0, 0, 0,
      100, 100, 0, 0,
      st.border,
      st.outline,
      0,
      5,
      0, 0, 0, 1,
    ].join(','));
  }
  header.push('', '[Events]', 'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text', ...lines, '');
  return header.join('\n');
}

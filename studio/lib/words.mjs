// 逐词字幕：把整句 cue 拆成词级 cue（用 whisper 的词时间戳）
export const R = (n) => Math.round(n * 1000) / 1000;

/**
 * @param {Array<{start:number,end:number,text:string,words?:Array<{start:number,end:number,word:string}>}>} cues
 * @param {object} opts
 * @param {number} opts.offset   整体平移（源时间 → 节目时间）
 * @param {number} opts.minDur   每个词最少显示多久
 * @param {number} opts.maxGap   词之间留的最大空隙（超过就截断到这个词结束）
 * @returns {Array<{start:number,end:number,text:string,word:boolean}>}
 */
export function expandToWords(cues, { offset = 0, minDur = 0.16, maxGap = 0.35 } = {}) {
  const out = [];
  for (const cue of cues ?? []) {
    const words = Array.isArray(cue.words) ? cue.words : [];
    if (!words.length) continue;
    const clean = words
      .map((w) => ({ start: Number(w.start), end: Number(w.end), text: String(w.word ?? '').trim() }))
      .filter((w) => w.text && Number.isFinite(w.start) && Number.isFinite(w.end))
      .sort((a, b) => a.start - b.start);

    clean.forEach((w, i) => {
      const next = clean[i + 1];
      let end = Math.max(w.end, w.start + 0.05);
      // 长停顿不要挂在这一个词上
      if (next && end > next.start - 0.02) end = Math.min(end, next.start);
      end = Math.min(end, w.start + (maxGap + minDur));
      const start = R(w.start + offset);
      const finish = R(Math.max(end, w.start + minDur) + offset);
      if (finish - start < 0.05) return;
      out.push({ start, end: finish, text: w.text, word: true });
    });
  }
  out.sort((a, b) => a.start - b.start);
  return out;
}

/** 给 UI 用：把词级 cue 合并回一句（副标题/回退用） */
export function joinWords(words) {
  return (words ?? []).map((w) => w.text).join('').replace(/\s+/g, ' ').trim();
}

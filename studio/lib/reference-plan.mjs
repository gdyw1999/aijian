// 参考片 + AI：把本地分析（镜头表、台词、运动量）交给模型，产出一份「复刻方案」。
// 模型只看采样摘要 + 台词，不看整段视频：便宜、可复现、失败能退回纯本地骨架。
import { chat } from './providers.mjs';

const SYSTEM = `你是剪辑指导。用户给你一条参考片的体检数据（镜头切点、片段时长、运动量、台词），
你要判断它「怎么剪的」，并给出一份用 ai剪（一个本地时间线剪辑台）复刻它的方案。

ai剪 能做的事：按时间线拼接片段、给片段加转场（硬切/闪白/淡入淡出）、烧字幕（字号 16-200、可调横向纵向位置）、
铺旁白与配乐（音量、闪避）、用画布卡片做标题页/数据页/截图卡、导出 1080p。
ai剪 做不到：真实运镜、复杂三维转场、专业调色、逐帧特效。

只输出一个 JSON 对象，不要解释、不要代码块外的文字。字段：
{
  "genre": "口播/产品/混剪/教程/剧情/其他",
  "summary": "一句话说这条片子是怎么剪的",
  "pace": { "bpm": 数字或null, "avgCut": 数字, "note": "节奏说明" },
  "structure": [ { "from": 秒, "to": 秒, "role": "钩子/铺垫/论证/证据/转折/收尾", "how": "这一段靠什么抓人" } ],
  "replicate": [ { "at": 秒, "dur": 秒, "shots": "画面该放什么", "source": "实拍/录屏/截图/纯文字卡/素材库", "subtitle": "这一段的字幕要点", "note": "复刻要点或做不了的地方" } ],
  "subtitle": { "size": 建议字号, "y": 0.9, "style": "box/plain/yellow/blue", "note": "依据参考片字幕推测" },
  "music": { "mood": "情绪", "bpm": 数字或null },
  "risks": ["复刻时容易翻车的点"]
}
数字用秒。replicate 要覆盖整条片子的时间，不要漏段。
分镜数组最多 12 条，每条文字简短，保证 JSON 能完整闭合。`;

/** 从 measure.cuts() 的结果里拼出镜头表 */
export function shotsFromAnalysis(analysis) {
  const p = analysis?.probe ?? {};
  const duration = Number(p.duration ?? 0);
  const cuts = analysis?.cuts ?? {};
  const perThreshold = cuts.scene ?? {};
  let times = [];
  for (const [k, v] of Object.entries(perThreshold)) {
    if (Array.isArray(v) && v.length >= times.length) times = v.slice();
  }
  if (!times.length) {
    // 没有 scene 切点时，用逐帧差分的尖峰当作切点候选
    const changes = cuts.frameDiff?.firstChanges ?? [];
    times = changes.filter((c) => Number(c.mae) >= Math.max(6, Number(cuts.frameDiff?.medianMae ?? 0) * 1.8)).map((c) => c.t);
  }
  const marks = [0, ...times.map(Number).filter((t) => t > 0.05 && (!duration || t < duration - 0.05)), duration || Number(times.at(-1) ?? 0)];
  marks.sort((a, b) => a - b);
  const shots = [];
  for (let i = 1; i < marks.length; i += 1) {
    const start = marks[i - 1];
    const dur = marks[i] - start;
    if (dur > 0.05) shots.push({ start: +start.toFixed(2), duration: +dur.toFixed(2) });
  }
  return shots;
}

/** 把本地分析压成一段模型能读的摘要文本 */
export function buildDigest({ analysis, cues = [], target, path, frames = [] }) {
  const p = analysis?.probe ?? {};
  const cuts = analysis?.cuts ?? {};
  const fd = cuts.frameDiff ?? {};
  const shots = shotsFromAnalysis(analysis);
  const lines = [];

  lines.push(`参考片：${String(path ?? '').split(/[\\/]/).pop() ?? '未知'}`);
  const dur = Number(p.duration ?? 0);
  lines.push(`时长 ${dur.toFixed(2)}s，${p.width ?? '?'}×${p.height ?? '?'}，${String(p.fpsRaw ?? p.fps ?? '?')}fps`);
  lines.push(`切点判读：${cuts.verdict ?? '未知'}；每秒约 ${fd.estimatedCutsPerSecond ?? '?'} 次画面变化；帧差中位数 ${fd.medianMae ?? '?'}、p95 ${fd.p95Mae ?? '?'}`);
  if (target) lines.push(`目标成片时长：约 ${target}s`);

  if (shots.length) {
    lines.push(`\n镜头（共 ${shots.length} 段，按检测到的切点切）：`);
    shots.slice(0, 120).forEach((s, i) => {
      const seen = frames.find((f) => f.index === i);
      const look = seen
        ? `｜画面：${[seen.shotSize, seen.subject].filter(Boolean).join('·')}${seen.text ? `｜片中字：${seen.text}` : ''}${seen.tone ? `｜${seen.tone}` : ''}`
        : '';
      lines.push(`${i + 1}. ${s.start.toFixed(2)}s 起，${s.duration.toFixed(2)}s 长${look}`);
    });
  } else {
    lines.push('\n没有检测到明显切点（可能是长镜头、叠化转场，或整片一直在动）。');
  }

  if (cues.length) {
    lines.push(`\n台词（共 ${cues.length} 句）：`);
    for (const c of cues.slice(0, 200)) {
      lines.push(`${Number(c.start ?? 0).toFixed(2)}s ${String(c.text ?? '').trim()}`);
    }
  } else {
    lines.push('\n没有台词（无人声，或还没做语音识别）。');
  }

  return lines.join('\n');
}

/** 从模型回包里抠出 JSON（容忍 ```json 围栏和前后废话） */
export function parsePlan(text) {
  const raw = String(text ?? '').trim();
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : raw;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('模型没有返回 JSON');
  const json = candidate.slice(start, end + 1);
  let plan;
  try {
    plan = JSON.parse(json);
  } catch (e) {
    throw new Error(`模型返回的 JSON 解析失败：${e.message}`);
  }
  if (!plan || typeof plan !== 'object') throw new Error('模型返回的不是对象');
  plan.structure = Array.isArray(plan.structure) ? plan.structure : [];
  plan.replicate = Array.isArray(plan.replicate) ? plan.replicate : [];
  plan.risks = Array.isArray(plan.risks) ? plan.risks : [];
  return plan;
}

export async function planWithAI(providerId, { analysis, cues, target, path, frames = [] }) {
  const digest = buildDigest({ analysis, cues, target, path, frames });
  const turn = await chat(providerId, [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: digest },
  ], null, { maxTokens: 7000 });
  let plan;
  try {
    plan = parsePlan(turn.text);
  } catch (e) {
    // 回包可能被 max_tokens 截断：再要一次，明确要求精简
    const retry = await chat(providerId, [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: `${digest}\n\n上一次输出被截断了。这次结构最多 6 条、分镜最多 10 条，每条不超过 30 个汉字，保证 JSON 完整闭合。` },
    ], null, { maxTokens: 7000 });
    plan = parsePlan(retry.text);
  }
  return { plan, digest, raw: turn.text };
}

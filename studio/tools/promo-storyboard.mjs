// 生成 ai剪 宣传片分镜表：时间码由 timing.json 实测秒数累加，字幕文本把「爱剪」换成「ai剪」
import { readFileSync, writeFileSync } from 'node:fs';

const TIMING = 'E:/ai剪辑/promo/audio/timing.json';
const OUT = 'E:/ai剪辑/promo/分镜表.md';
const GAP = 0.22; // 句间留白，剪的时候按这个垫

const shots = [
  ['钩子：黑底 → ai剪 logo 弹出，标题「低成本 · 可视化 · AI 剪辑台」', '字卡+动效'],
  ['价格：大字「本体 0 元」，下方小字「成本 = 你自己的模型额度」', '字卡'],
  ['生态：一排 .motion 模板封面横向滑过（不少于 8 张）', '截图：MotionGit 模板列表'],
  ['转场：画面压暗，白字「但你可能遇到过这些」', '字卡'],
  ['对比：左边把 .motion 丢给助手的对话（满屏 JSON/代码），右边黑屏「看不到画面」', '录屏 A：对话窗口'],
  ['阿杜剪辑台界面全景（灰调处理，突出面板多、信息密）', '截图：阿杜主界面'],
  ['会员/权益页局部，价格打码，只留「付费使用」', '截图：权益页'],
  ['进度条卡在 40%，旁边「功能逐步开放中…」', '字卡+动效'],
  ['出场：ai剪 logo 砸下 + 大字「所以我做了 ai剪」', '动效'],
  ['左右两列清单：保留 / 舍弃（舍弃项灰掉）', '字卡'],
  ['两条被划掉的项：内置阿杜、直连 motiongit 账号（红线划过去）', '字卡+动效'],
  ['架构图：你的 AI 助手 ⇄ ai剪 ⇄ 本地素材（素材不出机器）', '图示'],
  ['版本徽章 v1.0.0 + 「出生即完全体」', '截图：关于/版本页'],
  ['两个勾：完全免费 ✓ 不强制用模板 ✓', '字卡'],
  ['时间线实操：拖素材进轨 → 切片 → 加字幕 → 播放', '录屏 B：剪辑台操作'],
  ['参考片页：粘路径 → 分析出切点 → 生成模板 → 进时间线', '录屏 C：参考片流程'],
  ['两次返稿对比：第一版粗糙 / 第二版像样（左右并排）', '截图对比 ×2'],
  ['自动切分前后：一条长片 → 按镜头铺满轨道（前后对比）', '录屏 D + 对比'],
  ['路线图三格：已做 / 在做 / 计划', '字卡'],
  ['天平：一端「画质」一端「模型能力」，此消彼长', '图示+动效'],
  ['模板广场界面 + 现有模板够用的示意', '截图：模板广场'],
  ['结论大字：「不二之选」', '字卡'],
  ['阿杜剪辑台官网 / 制片人页面', '截图：外部页面'],
  ['三个词依次砸出：更专业 / 更全面 / 更完善', '字卡+动效'],
  ['「成百上千个模板」+ 持续更新的数字滚动', '截图+动效'],
  ['钱包特写或空口袋图标 + 「囊中羞涩」，语气自嘲', '字卡/表情包'],
  ['GitHub 仓库首页（含 star 数）', '截图：仓库页'],
  ['代码 diff / 一个 PR 被合并的画面', '截图或录屏 E：GitHub PR'],
  ['提交记录 / 贡献热力图（体现一个人开发）', '截图：commit 记录'],
  ['issue 列表 + 私信入口并排', '截图：issue 页'],
  ['暗场，打字机逐个出字「初心」', '字卡+动效'],
  ['门槛对比：左边高墙+门票，右边平地+开门', '图示'],
  ['价格牌翻面：正面「￥门槛费」→ 翻过来是空的', '字卡+动效'],
  ['快剪蒙太奇：多个成片片段快速闪过 + 大字「解放」', '录屏 F：成片混剪'],
  ['黑底白字：「感谢你看到最后」', '字卡'],
  ['一键三连动画（点赞/投币/收藏依次点亮）', '动效/字卡'],
  ['GitHub Star 按钮特写，鼠标点下去 +1', '截图/录屏：Star 按钮'],
];

const timing = JSON.parse(readFileSync(TIMING, 'utf8'));
const lines = timing.lines;

const toText = (s) => String(s).replaceAll('爱剪', 'ai剪');
const mmss = (t) => {
  const r = Math.round(t * 10) / 10;          // 先四舍五入，避免出现 02:60.0
  const m = Math.floor(r / 60);
  const s = r - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
};

let at = 0;
const rows = [];
for (let i = 0; i < lines.length; i += 1) {
  const d = lines[i].seconds;
  const [shot, kind] = shots[i] ?? ['（待定）', ''];
  rows.push({ i: i + 1, start: at, end: at + d, dur: d, text: toText(lines[i].text), shot, kind });
  at += d + (i < lines.length - 1 ? GAP : 0);
}

const total = at;
const chapters = [
  ['钩子与价格', 1, 2],
  ['痛点', 3, 8],
  ['ai剪 是什么', 9, 15],
  ['参考片 → 模板', 16, 19],
  ['取舍与适合谁', 20, 26],
  ['开源与初心', 27, 37],
];

const kinds = {};
const bucket = (k) => {
  if (/字卡/.test(k)) return '字卡';
  if (/录屏/.test(k)) return '录屏';
  if (/截图/.test(k)) return '截图';
  if (/图示/.test(k)) return '图示';
  return '动效';
};
for (const r of rows) {
  const k = bucket(r.kind);
  kinds[k] = (kinds[k] ?? 0) + 1;
}

let md = `# ai剪 宣传片 · 分镜表\n\n`;
md += `- 配音：CosyVoice 克隆（说话样本17s干净版），共 ${lines.length} 句，实测 ${timing.total.toFixed(2)}s\n`;
md += `- 排布：句间留白 ${GAP}s，成片总长约 **${mmss(total)}（${total.toFixed(1)}s）**\n`;
md += `- 字幕：配音读「爱剪」，字幕文本统一写 **ai剪**（下表第三列已是替换后的）\n`;
md += `- 音频：\`E:\\ai剪辑\\promo\\audio\\lineXX.mp3\`，每句秒数见 \`timing.json\`\n\n`;

md += `## 章节\n\n| 章节 | 时间码 | 句 |\n| --- | --- | --- |\n`;
for (const [name, a, b] of chapters) {
  md += `| ${name} | ${mmss(rows[a - 1].start)} – ${mmss(rows[b - 1].end)} | ${a}–${b} |\n`;
}
md += `\n## 素材清单\n\n| 类型 | 数量 |\n| --- | --- |\n`;
for (const [k, v] of Object.entries(kinds)) md += `| ${k} | ${v} |\n`;

md += `\n## 逐句分镜\n\n| # | 时间码 | 台词（字幕） | 画面 | 素材 |\n| --- | --- | --- | --- | --- |\n`;
for (const r of rows) {
  md += `| ${r.i} | ${mmss(r.start)} – ${mmss(r.end)} (${r.dur.toFixed(2)}s) | ${r.text} | ${r.shot} | ${r.kind} |\n`;
}

writeFileSync(OUT, md, 'utf8');
console.log(`写好：${OUT}`);
console.log(`总长 ${mmss(total)} (${total.toFixed(1)}s)，${rows.length} 句`);
console.log('素材统计：', JSON.stringify(kinds, null, 0));

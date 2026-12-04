// 一键成片：把素材自动切成节奏片段，加转场，拼成一条时间线
// 两种切法：smart（按静音检测去停顿，更自然）/ 均匀切（不依赖音频）
import { probeMedia } from './project.mjs';
import { detectShots, detectSpeech, planCuts } from './detect.mjs';
import { decodePcm, detectBeats, detectBeatsPrecise, estimateBpm } from './beats.mjs';
import { transcribe } from './asr.mjs';

const TRANSITIONS = ['zoom', 'dissolve', 'push', 'wipe'];

const R = (n) => Math.round(n * 1000) / 1000;

/**
 * 把源时间上的字幕映射到新时间线：只有和片段窗口相交的部分才保留
 * @param {Array<{start,duration,in}>} clips 时间线上的片段
 * @param {Array<{start,end,text}>} cues 源时间上的字幕
 */
export function mapCuesToTimeline(clips, cues) {
  const out = [];
  for (const cue of cues) {
    // 一句只归给「起点所在」的那个片段，避免同一句跨两个片段时重复出现
    const host = clips.find((c) => cue.start >= (c.in ?? 0) && cue.start < (c.in ?? 0) + c.duration);
    if (!host) continue;
    const winStart = host.in ?? 0;
    const b = Math.min(cue.end, winStart + host.duration);
    const len = b - cue.start;
    if (len < 0.15) continue;
    const text = String(cue.text ?? '').trim();
    if (!text) continue;
    out.push({
      start: R(host.start + (cue.start - winStart)),
      duration: R(len),
      text,
    });
  }
  out.sort((x, y) => x.start - y.start);
  return out;
}

/**
 * @param {object} opts
 * @param {string[]} opts.sources     素材路径
 * @param {number}   opts.seconds     目标时长
 * @param {number}   opts.segment     均匀切时的单段长度（默认 3s）
 * @param {boolean}  opts.smart       按静音检测切（默认 false）
 * @param {number}   opts.noiseDb     静音门限
 * @param {boolean}  opts.transitions 是否加转场
 */
export async function autoFilm({
  sources = [], seconds = 20, segment = 3, width = 1280, height = 720, fps = 30,
  name = '一键成片', transitions = true, smart = false, noiseDb = -30,
  captions = false, asrModel = 'base', mode = '', shotThreshold = 0.3,
  musicPath = '', beatStep = 2, musicVolume = 0.5,
} = {}) {
  const list = (Array.isArray(sources) ? sources : [sources]).filter(Boolean);
  if (!list.length) return { ok: false, error: '没有素材' };

  const ready = [];
  for (const src of list) {
    const info = await probeMedia(src);
    if (info.ok && info.kind !== 'audio' && info.duration > 0.5) ready.push(info);
  }
  if (!ready.length) return { ok: false, error: '素材都读不出时长（需要视频或图片）' };

  const target = Math.max(2, Number(seconds) || 20);
  const seg = Math.max(0.8, Number(segment) || 3);

  // 先算出每段素材里要保留的区间
  const how = mode || (smart ? 'speech' : 'uniform');
  const plan = [];
  let beatInfo = null;

  if (how === 'beat') {
    if (!musicPath) return { ok: false, error: '按节拍切需要给一首音乐' };

    // 先试 librosa（频谱起音，准）；没有 Python 环境就退回能量法
    let beats = null;
    let tempo = null;
    let beatEngine = 'energy';
    const precise = await detectBeatsPrecise(musicPath).catch(() => ({ ok: false }));
    if (precise.ok && precise.beats.length >= 2) {
      beats = precise.beats;
      tempo = precise.tempo;
      beatEngine = precise.engine ?? 'librosa';
    } else {
      const dec = await decodePcm(musicPath);
      if (!dec.ok) return { ok: false, error: dec.error ?? '读不出音乐' };
      const b = detectBeats(dec.samples, dec.sampleRate);
      if (!b.ok || b.beats.length < 2) return { ok: false, error: '这段音乐里没找到明显的节拍' };
      beats = b.beats;
      tempo = estimateBpm(b.beats);
    }

    // 每 beatStep 拍切一刀
    const step = Math.max(1, Math.round(Number(beatStep) || 2));
    const points = beats.filter((_, i) => i % step === 0);
    const totalMusic = beats[beats.length - 1];
    if (totalMusic - points[points.length - 1] > 0.25) points.push(totalMusic);

    const segs = [];
    for (let i = 1; i < points.length; i += 1) {
      const len = R(points[i] - points[i - 1]);
      if (len < 0.3) continue;
      segs.push(len);
    }
    if (!segs.length) return { ok: false, error: '拍点太密，切不出片段' };

    // 视频素材按顺序轮流填每段
    let srcIndex = 0;
    let offset = 0;
    for (const len of segs) {
      const info = ready[srcIndex % ready.length];
      const usable = Math.max(0.5, info.duration - 0.2);
      let inPoint = offset % Math.max(0.5, usable - len);
      if (inPoint + len > usable) inPoint = 0;
      plan.push({ info, in: R(inPoint), duration: R(Math.min(len, usable)) });
      offset = R(offset + len);
      if (offset > usable * 0.9) { srcIndex += 1; offset = 0; }
    }
    beatInfo = { bpm: tempo ? Math.round(tempo) : null, beats: beats.length, segments: segs.length, engine: beatEngine };
  } else for (const info of ready) {
    if (how === 'shots') {
      const det = await detectShots(info.path, { threshold: shotThreshold, minShot: 0.6, duration: info.duration });
      if (det.ok && det.shots.length) {
        const cuts = planCuts(det.shots, { maxClip: Math.max(3, seg * 2), minClip: 0.5 });
        for (const c of cuts) plan.push({ info, in: c.start, duration: R(c.end - c.start) });
        continue;
      }
    } else if (how === 'speech' && info.hasAudio) {
      const det = await detectSpeech(info.path, { noiseDb, minSilence: 0.45, pad: 0.06, duration: info.duration });
      if (det.ok && det.speech.length) {
        const cuts = planCuts(det.speech, { maxClip: Math.max(3, seg * 2), minClip: 0.5 });
        for (const c of cuts) plan.push({ info, in: c.start, duration: R(c.end - c.start) });
        continue;
      }
    }
    // 均匀切
    const usable = Math.max(0.5, info.duration - 0.2);
    const n = Math.max(1, Math.round(target / ready.length / seg));
    const span = Math.min(seg, usable / n);
    for (let i = 0; i < n; i += 1) {
      plan.push({
        info,
        in: R(Math.min(usable - span, (usable / n) * i)),
        duration: R(span),
      });
    }
  }

  // 目标更短：从前往后截断
  let total = plan.reduce((n, p) => n + p.duration, 0);
  if (total > target) {
    const kept = [];
    let acc = 0;
    for (const p of plan) {
      if (acc + p.duration <= target) { kept.push(p); acc += p.duration; continue; }
      const rest = R(target - acc);
      if (rest >= 0.5) kept.push({ ...p, duration: rest });
      break;
    }
    plan.length = 0;
    plan.push(...kept);
    total = plan.reduce((n, p) => n + p.duration, 0);
  }

  const clips = [];
  let cursor = 0;
  for (const p of plan) {
    clips.push({
      id: `auto-${clips.length}`,
      kind: 'video',
      src: p.info.path,
      label: p.info.name,
      start: R(cursor),
      in: p.in,
      duration: p.duration,
      srcDuration: p.info.duration,
    });
    cursor = R(cursor + p.duration);
  }

  if (transitions && clips.length > 1) {
    const d = 0.5;
    for (let i = 1; i < clips.length; i += 1) {
      clips[i].transitionIn = { type: TRANSITIONS[(i - 1) % TRANSITIONS.length], duration: d };
      // 转场要两段同时在场：把后一段往前多留 d 秒素材，总时长基本不变
      const room = Math.max(0, (clips[i].srcDuration ?? Infinity) - (clips[i].in ?? 0) - clips[i].duration);
      const add = Math.min(d, room);
      clips[i].start = R(Math.max(clips[i - 1].start + 0.1, clips[i].start - add));
      clips[i].duration = R(clips[i].duration + add);
    }
    cursor = R(Math.max(...clips.map((c) => c.start + c.duration)));
  }

  const project = {
    schema: 'adu-timeline/1',
    id: `p-auto-${Date.now().toString(36)}`,
    name: String(name).slice(0, 40),
    width, height, fps,
    duration: Math.max(1, R(cursor)),
    markers: [],
    tracks: [
      { id: 't-text', kind: 'text', name: '字幕', clips: [] },
      { id: 't-v2', kind: 'video', name: '视频 2', clips: [] },
      { id: 't-v1', kind: 'video', name: '视频 1', clips },
      { id: 't-a1', kind: 'audio', name: '音频', clips: [] },
    ],
  };

  // 自动字幕：每段素材只转写一次，再按切点映射
  let captionCount = 0;
  let asrNote = '';
  if (captions) {
    const bySrc = new Map();
    for (const clip of clips) {
      if (!bySrc.has(clip.src)) bySrc.set(clip.src, []);
      bySrc.get(clip.src).push(clip);
    }
    const textTrack = project.tracks.find((t) => t.kind === 'text');
    for (const [src, srcClips] of bySrc) {
      try {
        const r = await transcribe(src, { model: asrModel, language: 'zh' });
        if (!r.ok) continue;
        const mapped = mapCuesToTimeline(srcClips, r.cues);
        for (const m of mapped) {
          textTrack.clips.push({
            id: `cap-${textTrack.clips.length}`,
            kind: 'text',
            text: m.text,
            text2: '',
            start: m.start,
            duration: m.duration,
            size: 58,
            color: '#ffffff',
            y: 0.82,
            speed: 1,
            volume: 1,
            transform: { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 },
          });
          captionCount += 1;
        }
      } catch (e) {
        asrNote = `（字幕失败：${e.message.slice(0, 60)}）`;
      }
    }
    textTrack.clips.sort((a, b) => a.start - b.start);
  }

  // 节拍模式：顺手把这首音乐铺进音频轨（带闪避）
  if (how === 'beat' && musicPath) {
    try {
      const { addMusic } = await import('./editor.mjs');
      await addMusic(project, { src: musicPath, volume: musicVolume, duck: true });
      project.duration = Math.max(project.duration, R(cursor));
    } catch {
      // 音乐没铺上不影响画面
    }
  }

  const modeLabel = how === 'shots' ? '按镜头切'
    : how === 'speech' ? '按语音切'
      : how === 'beat' ? `按节拍切（${beatInfo?.bpm ?? '?'} BPM · ${beatInfo?.engine === 'librosa' ? 'librosa' : '能量法'}）`
        : '均匀切';
  return {
    ok: true,
    project,
    summary: `${modeLabel}：${ready.length} 段素材 → ${clips.length} 个片段，共 ${project.duration}s`
      + (captions ? `，${captionCount} 条字幕${asrNote}` : ''),
  };
}

import * as P from './paths.mjs';
// 出片：把工程交给 ffmpeg 合成 mp4。
// 思路：每个片段 → trim/变速/缩放 → 叠到黑底上（用 enable 窗口控制出现时间），字幕用 drawtext，音频用 amix。
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { generateMask, generateTrackedMask } from './mask.mjs';
import { pickEncoderArgs } from './codec.mjs';
import { buildAss } from './karaoke.mjs';

export const FFMPEG = P.FFMPEG;
export const FFPROBE = P.FFPROBE;
const FONT = 'C\\:/Windows/Fonts/msyh.ttc';

export const EXPORT_ROOT = P.EXPORT_ROOT;

// 正在跑的导出：jobId → { kill }，用来中途取消
export const runningExports = new Map();

/** 取消一个正在跑的导出；返回有没有这个作业 */
export function cancelExportRun(jobId) {
  const handle = runningExports.get(jobId);
  if (!handle) return false;
  handle.kill();
  return true;
}

const f = (n) => Number(n.toFixed(3));

/** 关键帧 → ffmpeg 分段线性表达式（t 是节目时间） */
function piecewise(keys, prop, start, easing = 'linear') {
  if (!Array.isArray(keys) || !keys.length) return null;
  const pts = keys.map((k) => [start + (k.t ?? 0), k[prop]]);
  if (pts.length === 1) return String(pts[0][1]);
  // smoothstep：3p²−2p³，两端更柔和
  const ease = (p) => (easing === 'smooth' ? `((${p})*(${p})*(3-2*(${p})))` : p);
  let expr = String(pts[pts.length - 1][1]);
  for (let i = pts.length - 1; i > 0; i -= 1) {
    const [t1, v1] = pts[i - 1];
    const [t2, v2] = pts[i];
    const span = (t2 - t1) || 1;
    const p = `(t-${t1})/${span}`;
    expr = `if(lt(t,${t2}),(${v1}+(${v2}-${v1})*${ease(p)}),${expr})`;
  }
  return expr;
}

/** 同轨前后重叠多少秒——重叠区就是交叉溶解区 */
function overlapInfo(track, clip) {
  const i = track.clips.indexOf(clip);
  const prev = i > 0 ? track.clips[i - 1] : null;
  const next = i >= 0 && i + 1 < track.clips.length ? track.clips[i + 1] : null;
  return {
    inOverlap: prev ? Math.max(0, prev.start + prev.duration - clip.start) : 0,
    outOverlap: next ? Math.max(0, clip.start + clip.duration - next.start) : 0,
  };
}

/** 源文件有没有音轨——没有就不许接 [n:a]，不然整个 filtergraph 会报错 */
export function probeHasAudio(src) {
  return new Promise((resolve) => {
    const child = spawn(FFPROBE, [
      '-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', src,
    ], { windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => { out += d.toString(); });
    child.on('error', () => resolve(false));
    child.on('close', () => resolve(out.includes('audio')));
  });
}

/** 把字幕文本写成临时文件，避免 drawtext 转义地狱 */
function textFile(dir, id, text) {
  const file = join(dir, `text-${id}.txt`);
  writeFileSync(file, text, 'utf8');
  return file.replace(/\\/g, '/').replace(/:/g, '\\:');
}

function escapePath(p) {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

/**
 * 生成 ffmpeg 参数。返回 { args, inputs, output }
 */
export function buildExportArgs(project, outputPath, workDir, audioSources = new Set(), maskPaths = new Map(), opts = {}) {
  mkdirSync(workDir, { recursive: true });

  const W = project.width;
  const H = project.height;
  const fps = project.fps;
  const duration = project.duration;

  const args = ['-y', '-v', 'error', '-progress', 'pipe:1'];
  const inputs = [];
  const addInput = (src, isMask = false) => {
    if (!inputs.includes(src)) inputs.push(src);
    const i = inputs.indexOf(src);
    if (isMask) maskInputs.add(i);
    return i;
  };

  const chains = [];
  const videoLabels = [];
  const flashItems = [];
  const darkItems = [];
  let labelIndex = 0;
  const nextLabel = () => `v${labelIndex++}`;
  const maskInputs = new Set();

  // 轨道顺序：数组靠前的在上层；vf 里先叠底下的，所以倒序处理
  const videoTracks = project.tracks.filter((t) => t.kind === 'video').slice().reverse();

  for (const track of videoTracks) {
    for (const clip of track.clips) {
      const start = f(clip.start);
      const end = f(clip.start + clip.duration);
      const inputIndex = addInput(clip.src);
      const speed = clip.speed || 1;

      const parts = [];
      if (clip.kind === 'image') {
        parts.push(`[${inputIndex}:v]loop=loop=-1:size=1:start=0,trim=duration=${clip.duration},setpts=PTS-STARTPTS`);
      } else if (clip.speedRamp && !clip.freeze && !clip.reversed) {
        // 速度曲线：按输出时间切 6 段，每段取对应源区间、缩放到等长输出，再拼起来
        const segs = 6;
        const T = clip.duration;
        const r = clip.speedRamp;
        const srcPos = (pp) => {
          const k = Math.max(0, Math.min(1, pp));
          return T * (r.from * k + (r.to - r.from) * k * k / 2);
        };
        const splits = [];
        for (let i = 0; i < segs; i += 1) splits.push(nextLabel());
        chains.push(`[${inputIndex}:v]split=${segs}${splits.map((l) => `[${l}]`).join('')}`);
        const outs = [];
        for (let i = 0; i < segs; i += 1) {
          const p0 = i / segs;
          const p1 = (i + 1) / segs;
          const s0 = srcPos(p0);
          const s1 = srcPos(p1);
          const ds = Math.max(0.001, s1 - s0);
          const dOut = T / segs;
          const outL = nextLabel();
          chains.push(`[${splits[i]}]trim=start=${f((clip.in ?? 0) + s0)}:duration=${f(ds)},setpts=(PTS-STARTPTS)*${f(dOut / ds)}[${outL}]`);
          outs.push(outL);
        }
        const ramped = nextLabel();
        chains.push(`${outs.map((l) => `[${l}]`).join('')}concat=n=${segs}:v=1:a=0[${ramped}]`);
        parts.push(`[${ramped}]null`);
      } else {
        const srcIn = f(clip.in ?? 0);
        const srcDur = clip.freeze ? f(clip.duration) : f(clip.duration * speed);
        parts.push(`[${inputIndex}:v]trim=start=${srcIn}:duration=${srcDur},setpts=PTS-STARTPTS`);
        if (clip.freeze) {
          parts.push(`tpad=stop_mode=clone:stop_duration=${f(clip.duration)}`);
        } else if (clip.reversed) {
          parts.push('reverse');
        } else if (speed !== 1) {
          parts.push(`setpts=PTS/${speed}`);
        }
      }

      const opacity = clip.transform?.opacity ?? 1;
      const tr = clip.transform ?? {};
      const keys = Array.isArray(clip.keys) ? clip.keys : [];
      let scaleExpr = piecewise(keys, 'scale', start, clip.easing) ?? String(tr.scale ?? 1);
      let xExpr = piecewise(keys, 'x', start, clip.easing) ?? String(tr.x ?? 0);
      let yExpr = piecewise(keys, 'y', start, clip.easing) ?? String(tr.y ?? 0);

      // 图片推拉：按片段内进度从 from 缓慢到 to
      if (clip.kenBurns) {
        const kb = clip.kenBurns;
        const p = `min(1,max(0,(t-${start})/${f(clip.duration)}))`;
        const curve = `(${f(kb.from)}+(${f(kb.to)}-${f(kb.from)})*${p})`;
        scaleExpr = `(${scaleExpr})*${curve}`;
        // 摇移：整段里横向/纵向平移（单位是画布比例）
        if (kb.panX) xExpr = `(${xExpr})+${f(kb.panX)}*${p}`;
        if (kb.panY) yExpr = `(${yExpr})+${f(kb.panY)}*${p}`;
      }

      // 转场：入场类型决定缩放/位移/透明度怎么变
      const inc = clip.transitionIn;
      const incDur = inc?.duration ?? 0;
      const incType = inc?.type ?? 'dissolve';
      let extraX = '0';
      let extraY = '0';
      let fadeInByTransition = 0;

      if (incDur > 0) {
        if (incType === 'zoom') {
          scaleExpr = `(${scaleExpr})*(1+0.28*max(0,1-(t-${start})/${incDur}))`;
          fadeInByTransition = incDur;
        } else if (incType === 'push') {
          extraX = `if(lt(t,${f(start + incDur)}),(1-max(0,(t-${start})/${incDur}))*${W},0)`;
        } else if (incType === 'dissolve') {
          fadeInByTransition = incDur;
        } else if (incType === 'flash') {
          flashItems.push({ start, dur: incDur });
          fadeInByTransition = incDur;
        } else if (incType === 'dipblack') {
          darkItems.push({ start, dur: incDur });
          fadeInByTransition = incDur;
        } else if (incType === 'pushleft') {
          extraX = `if(lt(t,${f(start + incDur)}),(1-max(0,(t-${start})/${incDur}))*-${W},0)`;
        } else if (incType === 'slideup') {
          extraY = `if(lt(t,${f(start + incDur)}),(1-max(0,(t-${start})/${incDur}))*${H},0)`;
        } else if (incType === 'pushdown') {
          extraY = `if(lt(t,${f(start + incDur)}),(1-max(0,(t-${start})/${incDur}))*-${H},0)`;
        }
        // wipe 由 wipeChain 处理
      }

      // 如果下一段用推拉，这一段要往外让
      const idx = track.clips.indexOf(clip);
      const next = track.clips[idx + 1];
      const nextTr = next?.transitionIn;
      if (nextTr && nextTr.type === 'pushdown' && (nextTr.duration ?? 0) > 0) {
        const d2 = nextTr.duration;
        const s2 = f(next.start);
        extraY = `((${extraY}) + if(gt(t,${s2}),min(1,(t-${s2})/${d2})*${H},0))`;
      }
      if (nextTr && nextTr.type === 'pushleft' && (nextTr.duration ?? 0) > 0) {
        const d2 = nextTr.duration;
        const s2 = f(next.start);
        extraX = `((${extraX}) + if(gt(t,${s2}),min(1,(t-${s2})/${d2})*${W},0))`;
      }
      if (nextTr && nextTr.type === 'slideup' && (nextTr.duration ?? 0) > 0) {
        const d2 = nextTr.duration;
        const s2 = f(next.start);
        extraY = `((${extraY}) - if(gt(t,${s2}),min(1,(t-${s2})/${d2})*${H},0))`;
      }
      if (nextTr && nextTr.type === 'push' && (nextTr.duration ?? 0) > 0) {
        const d2 = nextTr.duration;
        const s2 = f(next.start);
        extraX = `((${extraX}) - if(gt(t,${s2}),min(1,(t-${s2})/${d2})*${W},0))`;
      }

      // 关键：把片段的时间轴平移到它在节目里的起点，否则 overlay 的 enable 窗口里没有帧
      parts.push(`setpts=PTS-STARTPTS+${start}/TB`);
      // 画中画：先缩到框大小再裁齐，overlay 用绝对坐标
      const pipBox = clip.frame
        ? {
            w: Math.max(2, Math.round((W * clip.frame.width) / 2) * 2),
            h: Math.max(2, Math.round((H * clip.frame.height) / 2) * 2),
            x: Math.round(W * clip.frame.x),
            y: Math.round(H * clip.frame.y),
          }
        : null;

      // 画幅：cover 铺满（放大后裁掉多余），contain 留黑（等比放进画布）
      if (pipBox) {
        parts.push(`scale=${pipBox.w}:${pipBox.h}:force_original_aspect_ratio=increase`);
        parts.push(`crop=${pipBox.w}:${pipBox.h}:(iw-${pipBox.w})/2:(ih-${pipBox.h})/2`);
      } else if (project.fit === 'cover') {
        parts.push(`scale=${W}:${H}:force_original_aspect_ratio=increase`);
        parts.push(`crop=${W}:${H}:(iw-${W})/2:(ih-${H})/2`);
      } else {
        parts.push(`scale=${W}:${H}:force_original_aspect_ratio=decrease`);
      }
      if (scaleExpr !== '1') {
        parts.push(`scale=w='trunc(iw*(${scaleExpr})/2)*2':h='trunc(ih*(${scaleExpr})/2)*2':eval=frame`);
      }
      // 画中画圆角：用 geq 做圆角遮罩（此时帧已经被缩到框大小，W/H 就是框的尺寸）
      if (clip.frame?.radius > 0) {
        const rx = Math.max(1, Math.round(Math.min(
          pipBox ? pipBox.w : W,
          pipBox ? pipBox.h : H,
        ) * (clip.frame.radius / 100)));
        parts.push('format=rgba');
        // 到「内矩形」的最近距离 ≤ 半径 就在圆角里（矩形四边中间会自动算成 0）
        parts.push(`geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='` +
          `if(lte(hypot(` +
          `max(max(${rx}-X,X-(W-${rx})),0),` +
          `max(max(${rx}-Y,Y-(H-${rx})),0)` +
          `),${rx}),255,0)'`);
      }

      // 擦除：按时间把这一段从左往右揭开（直接算 alpha，crop 不支持逐帧宽度）
      const wipeChain = [];
      if (incDur > 0 && incType === 'wipe') {
        const edge = `min(1,max(0,(T-${f(start)})/${f(incDur)}))*${W}`;
        wipeChain.push(
          'format=rgba',
          `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,${edge}),255,0)'`,
        );
      }

      // 光圈：以画面中心为圆心，半径随时间张开
      const irisChain = [];
      if (incDur > 0 && incType === 'iris') {
        const cx = W / 2;
        const cy = H / 2;
        const maxR = Math.sqrt(cx * cx + cy * cy);
        const radius = `min(1,max(0,(T-${f(start)})/${f(incDur)}))*${f(maxR)}`;
        irisChain.push(
          'format=rgba',
          `geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(hypot(X-${f(cx)},Y-${f(cy)}),${radius}),255,0)'`,
        );
      }

      if (wipeChain.length) parts.push(...wipeChain);
      if (irisChain.length) parts.push(...irisChain);

      // 叠化类转场靠 alpha，推/擦靠位移
      const alphaIn = Math.max(clip.fadeIn ?? 0, fadeInByTransition);
      const alphaOut = clip.fadeOut ?? 0;

      // 调色 + 模糊
      const col = clip.color ?? {};
      const b = col.brightness ?? 1;
      const c = col.contrast ?? 1;
      const sat = col.saturation ?? 1;
      if (b !== 1 || c !== 1 || sat !== 1) {
        parts.push(`eq=brightness=${f(b - 1)}:contrast=${f(c)}:saturation=${f(sat)}`);
      }
      // 调色曲线 / LUT
      const grade = clip.grade;
      if (grade?.curves) {
        const fmtPts = (pts) => pts.map((p) => `${f(p.x)}/${f(p.y)}`).join(' ');
        const parts2 = [];
        if (grade.curves.master) parts2.push(`master='${fmtPts(grade.curves.master)}'`);
        if (grade.curves.r) parts2.push(`r='${fmtPts(grade.curves.r)}'`);
        if (grade.curves.g) parts2.push(`g='${fmtPts(grade.curves.g)}'`);
        if (grade.curves.b) parts2.push(`b='${fmtPts(grade.curves.b)}'`);
        if (parts2.length) parts.push(`curves=${parts2.join(':')}`);
      }
      if (grade?.lut && existsSync(grade.lut)) {
        parts.push(`lut3d=file='${grade.lut.replace(/\\/g, '/').replace(/:/g, '\\:')}'`);
      }

      // 模糊：有模糊关键帧就做分段 gblur（enable 窗口切换），否则用固定值
      const blurKeys = keys.filter((k) => k.blur !== undefined);
      const blurMin = blurKeys.length ? Math.min(...blurKeys.map((k) => k.blur)) : 0;
      const blurMax = blurKeys.length ? Math.max(...blurKeys.map((k) => k.blur)) : 0;
      const blurStatic = clip.blur ?? 0;
      if (blurKeys.length && blurMax > 0.3) {
        const steps = Math.min(8, Math.max(2, Math.ceil(blurKeys.length * 1.5)));
        const blurSteps = [];
        for (let i = 0; i < steps; i += 1) {
          const p0 = i / steps;
          const p1 = (i + 1) / steps;
          const center = (p0 + p1) / 2;
          // 在这一小段里取插值后的模糊量
          let sigma = blurMin;
          const rel = center * clip.duration;
          for (let j = 0; j < blurKeys.length - 1; j += 1) {
            const a = blurKeys[j]; const b = blurKeys[j + 1];
            if (rel >= a.t && rel <= b.t) {
              const k = (rel - a.t) / ((b.t - a.t) || 1);
              sigma = a.blur + (b.blur - a.blur) * k;
              break;
            }
            if (rel > b.t) sigma = b.blur;
          }
          const px = sigma * (H / 1080);
          blurSteps.push({ from: start + p0 * clip.duration, to: start + p1 * clip.duration, sigma: px });
        }
        // 去掉重复的相邻段
        for (const st of blurSteps) {
          if (st.sigma <= 0.2) continue;
          parts.push(`gblur=sigma=${f(st.sigma)}:enable='between(t,${f(st.from)},${f(st.to)})'`);
        }
      } else if (blurStatic > 0) {
        parts.push(`gblur=sigma=${f(blurStatic * (H / 1080))}`);
      }

      // 旋转：关键帧旋转用 rotate 表达式（角度制 → 弧度）
      const rotKeys = keys.filter((k) => k.rotate !== undefined);
      const rotMax = rotKeys.length ? Math.max(...rotKeys.map((k) => Math.abs(k.rotate))) : 0;
      if (rotKeys.length && rotMax > 0.5) {
        let expr = '0';
        for (let j = rotKeys.length - 1; j > 0; j -= 1) {
          const a = rotKeys[j - 1]; const b = rotKeys[j];
          const span = (b.t - a.t) || 1;
          // 注意：t 是节目时间，插值要用「当前段起点」而不是片段起点
          expr = `if(lt(t,${f(start + b.t)}),(${f(a.rotate)}+(${f(b.rotate)}-${f(a.rotate)})*(t-${f(start + a.t)})/${f(span)}),${expr})`;
        }
        parts.push('format=rgba');
        parts.push(`rotate=angle='(${expr})*PI/180':fillcolor=black@0:ow=iw:oh=ih`);
      } else if (Math.abs(clip.transform?.rotate ?? 0) > 0.5) {
        parts.push('format=rgba');
        parts.push(`rotate=angle='${f(((clip.transform?.rotate ?? 0) * Math.PI) / 180)}':fillcolor=black@0:ow=iw:oh=ih`);
      }

      // 滤镜特效
      const eff = clip.effects;
      if (eff) {
        if (eff.pixelate > 1) {
          const px = eff.pixelate;
          parts.push(`scale=iw/${px}:ih/${px}:flags=neighbor`, `scale=${W}:${H}:flags=neighbor`);
        }
        if (eff.tone === 'mono') parts.push('hue=s=0');
        if (eff.tone === 'sepia') parts.push('colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131');
        if (eff.tone === 'cool') parts.push('colorbalance=bs=0.10:bm=0.08:rh=-0.04');
        if (eff.tone === 'warm') parts.push('colorbalance=rs=0.10:rm=0.08:bh=-0.04');
        if (eff.grain > 0) parts.push(`noise=alls=${Math.round(eff.grain * 40)}:allf=t`);
      }

      // 暗角：关键帧强度优先，没有关键帧就用静态值
      const vigKeys = keys.filter((k) => k.vignette !== undefined);
      const vigMax = vigKeys.length ? Math.max(...vigKeys.map((k) => k.vignette)) : 0;
      if (vigKeys.length && vigMax > 0.02) {
        const steps = Math.min(8, Math.max(2, vigKeys.length));
        for (let i = 0; i < steps; i += 1) {
          const p0 = i / steps; const p1 = (i + 1) / steps;
          const rel = ((p0 + p1) / 2) * clip.duration;
          let amt = vigKeys[0].vignette;
          for (let j = 0; j < vigKeys.length - 1; j += 1) {
            const a = vigKeys[j]; const b = vigKeys[j + 1];
            if (rel >= a.t && rel <= b.t) { amt = a.vignette + (b.vignette - a.vignette) * ((rel - a.t) / ((b.t - a.t) || 1)); break; }
            if (rel > b.t) amt = b.vignette;
          }
          if (amt <= 0.02) continue;
          parts.push(`vignette=${f(amt * (Math.PI / 2))}:enable='between(t,${f(start + p0 * clip.duration)},${f(start + p1 * clip.duration)})'`);
        }
      } else if ((clip.effects?.vignette ?? 0) > 0) {
        parts.push(`vignette=${f(clip.effects.vignette * (Math.PI / 2))}`);
      }

      // 抠像：把指定颜色变透明
      if (clip.chroma?.on) {
        const hex = (clip.chroma.color ?? '#00ff00').replace('#', '');
        parts.push('format=rgba');
        parts.push(`chromakey=color=0x${hex}:similarity=${f(clip.chroma.similarity ?? 0.28)}:blend=${f(clip.chroma.blend ?? 0.12)}`);
      }

      const label = nextLabel();
      const maskPath = maskPaths.get(clip.id);
      if (maskPath) {        // 蒙版：先铺满画布（透明底），再用灰度图做 alpha
        parts.push(`pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black@0`, 'format=rgba');
        const pre = `pre${labelIndex}`;
        const maskLabel = `msk${labelIndex}`;
        const maskIndex = addInput(maskPath, true);
        chains.push(`${parts.join(',')}[${pre}]`);
        chains.push(`[${maskIndex}:v]format=gray[${maskLabel}]`);
        chains.push(`[${pre}][${maskLabel}]alphamerge[${label}]`);
      } else {
        if (opacity < 1 || alphaIn > 0 || alphaOut > 0) {
          parts.push('format=rgba');
          if (opacity < 1) parts.push(`colorchannelmixer=aa=${opacity}`);
        }
        // 片段 PTS 已经平移到节目时间，fade 的 st 必须写节目时间，写 0 会"在到达之前就淡完了"
        if (alphaIn > 0) parts.push(`fade=t=in:st=${f(start)}:d=${f(Math.min(alphaIn, clip.duration))}:alpha=1`);
        if (alphaOut > 0) {
          const dur = Math.min(alphaOut, clip.duration);
          parts.push(`fade=t=out:st=${f(start + clip.duration - dur)}:d=${f(dur)}:alpha=1`);
        }
        chains.push(`${parts.join(',')}[${label}]`);
      }

      videoLabels.push({
        label, start, end,
        x: xExpr, y: yExpr, extraX, extraY, W, Hh: H, pip: pipBox ?? null,
      });
    }
  }

  // 底层黑场
  chains.push(`color=c=black:s=${W}x${H}:r=${fps}:d=${duration}[base]`);
  let current = 'base';
  let n = 0;
  for (const item of videoLabels) {
    const out = `mix${n++}`;
    const xBase = item.pip
      ? String(item.pip.x)
      : item.x === '0'
        ? '(main_w-overlay_w)/2'
        : `(main_w-overlay_w)/2+(${item.x})*${item.W}`;
    const xExpr = item.extraX && item.extraX !== '0' ? `(${xBase})+(${item.extraX})` : xBase;
    const yBase = item.pip
      ? String(item.pip.y)
      : item.y === '0'
        ? '(main_h-overlay_h)/2'
        : `(main_h-overlay_h)/2+(${item.y})*${item.Hh}`;
    const yExpr = item.extraY && item.extraY !== '0' ? `(${yBase})+(${item.extraY})` : yBase;
    chains.push(`[${current}][${item.label}]overlay=x='${xExpr}':y='${yExpr}':eval=frame:eof_action=pass:enable='between(t,${item.start},${item.end})'[${out}]`);
    current = out;
  }

  // 闪白：在切换点盖一层会呼吸的白，压在所有画面之上、字幕之下
  let darkIndex = 0;
  for (const item of darkItems) {
    const half = item.dur / 2;
    const src = `dksrc${darkIndex}`;
    const lab = `dark${darkIndex}`;
    darkIndex += 1;
    chains.push(`color=c=black:s=${W}x${H}:r=${fps}:d=${f(item.dur)}[${src}]`);
    chains.push(`[${src}]format=rgba,fade=t=in:st=0:d=${f(half)}:alpha=1,fade=t=out:st=${f(half)}:d=${f(half)}:alpha=1,setpts=PTS-STARTPTS+${f(item.start)}/TB[${lab}]`);
    const out = `mix${n++}`;
    chains.push(`[${current}][${lab}]overlay=x=0:y=0:eval=frame:eof_action=pass:enable='between(t,${f(item.start)},${f(item.start + item.dur)})'[${out}]`);
    current = out;
  }

  let flashIndex = 0;
  for (const item of flashItems) {
    const half = item.dur / 2;
    const src = `flsrc${flashIndex}`;
    const lab = `flash${flashIndex}`;
    flashIndex += 1;
    chains.push(`color=c=white:s=${W}x${H}:r=${fps}:d=${f(item.dur)}[${src}]`);
    chains.push(`[${src}]format=rgba,fade=t=in:st=0:d=${f(half)}:alpha=1,fade=t=out:st=${f(half)}:d=${f(half)}:alpha=1,setpts=PTS-STARTPTS+${f(item.start)}/TB[${lab}]`);
    const out = `mix${n++}`;
    chains.push(`[${current}][${lab}]overlay=x=0:y=0:eval=frame:eof_action=pass:enable='between(t,${f(item.start)},${f(item.start + item.dur)})'[${out}]`);
    current = out;
  }

  // 字幕：drawtext 叠在最上层
  const textClips = project.tracks
    .filter((t) => t.kind === 'text')
    .flatMap((t) => t.clips)
    .sort((a, b) => a.start - b.start);

  const styleOf = (key, size) => {
    switch (key) {
      case 'box':
        return { color: '#ffffff', border: 0, box: `box=1:boxcolor=black@0.62:boxborderw=${Math.round(size * 0.3)}` };
      case 'yellow':
        return { color: '#ffe066', border: Math.max(3, Math.round(size * 0.1)), box: '' };
      case 'blue':
        return { color: '#ffffff', border: 0, box: `box=1:boxcolor=0x1e6bff@0.85:boxborderw=${Math.round(size * 0.3)}` };
      default:
        return { color: '#ffffff', border: Math.max(2, Math.round(size * 0.07)), box: '' };
    }
  };

  let textIndex = 0;
  let karaCount = 0;
  for (const clip of textClips) {
    // 带词级时间的字幕交给 ASS（libass 做排版和逐词高亮）
    if (Array.isArray(clip.words) && clip.words.length >= 2) continue;
    const size = Math.round((clip.size ?? 64) * (H / 1080));
    const y = Math.round((clip.y ?? 0.82) * H);
    const tf = textFile(workDir, `${textIndex++}`, clip.text ?? '');
    const st = styleOf(clip.style ?? project.captionStyle ?? 'plain', size);
    const st2 = styleOf(clip.style ?? project.captionStyle ?? 'plain', Math.round(size * 0.74));
    const borderEsc = (b) => (b ? `borderw=${b}:bordercolor=black@0.75` : 'borderw=0');
    const alpha = `if(lt(t,${f(clip.start + (clip.fadeIn || 0))}),(t-${f(clip.start)})/${Math.max(0.001, clip.fadeIn || 0.001)},if(gt(t,${f(clip.start + clip.duration - (clip.fadeOut || 0))}),(${f(clip.start + clip.duration)}-t)/${Math.max(0.001, clip.fadeOut || 0.001)},1))`;
    const out = `txt${textIndex}`;
    chains.push(
      `[${current}]drawtext=fontfile='${FONT}':textfile='${tf}':fontcolor=${st.color}@1.0:` +
      `fontsize=${size}:${borderEsc(st.border)}${st.box ? ':' + st.box : ''}:` +
      `x=(w-text_w)*${f(clip.x ?? 0.5)}:y=${y}-text_h/2:alpha='${alpha}':enable='between(t,${f(clip.start)},${f(clip.start + clip.duration)})'[${out}]`,
    );
    current = out;

    // 译文第二行：小一号，压在原文下方
    if (clip.text2) {
      const tf2 = textFile(workDir, `${textIndex}t`, clip.text2);
      const size2 = Math.round(size * 0.74);
      const out2 = `${out}b`;
      chains.push(
        `[${current}]drawtext=fontfile='${FONT}':textfile='${tf2}':fontcolor=${st2.color}@0.92:` +
        `fontsize=${size2}:${borderEsc(st2.border)}${st2.box ? ':' + st2.box : ''}:` +
        `x=(w-text_w)/2:y=${y + Math.round(size * 0.95)}-text_h/2:alpha='${alpha}':enable='between(t,${f(clip.start)},${f(clip.start + clip.duration)})'[${out2}]`,
      );
      current = out2;
    }
  }

  // 卡拉OK字幕：整段生成一个 ASS，一次叠在画面上
  const assText = buildAss(project);
  if (assText) {
    const assFile = join(workDir, `karaoke-${Date.now()}-${karaCount++}.ass`);
    writeFileSync(assFile, assText, 'utf8');
    const assOut = `kara${karaCount}`;
    chains.push(`[${current}]ass=filename='${assFile.replace(/\\/g, '/').replace(/:/g, '\\:')}'[${assOut}]`);
    current = assOut;
  }

  // 音频：视频自带声 + 音频轨
  const audioClips = [];
  const anySolo = project.tracks.some((t) => t.solo);
  for (const track of project.tracks) {
    if (track.muted) continue;
    if (anySolo && !track.solo) continue;
    for (const clip of track.clips) {
      if (clip.kind === 'text') continue;
      if (clip.muted) continue;
      const vol = clip.volume ?? 1;
      if (vol <= 0 && !clip.volumeKeys?.length) continue;
      if (track.kind === 'audio' || clip.kind === 'video') {
        audioClips.push({ clip, vol });
      }
    }
  }

  const musicLabels = [];   // 配乐：有人声时要被压低
  const voiceLabels = [];   // 人声/旁白
  let aIndex = 0;

  // 同一个源被多个片段使用时，音频必须先 asplit 再用，
  // 否则 ffmpeg 把同一个 [n:a] 接到两处会死锁（画面不会，音频会）
  const audioPlan = [];
  for (const entry of audioClips) {
    if (!audioSources.has(entry.clip.src)) continue;   // 源没有音轨就跳过
    audioPlan.push({ ...entry, inputIndex: addInput(entry.clip.src) });
  }
  const usage = new Map();
  for (const p of audioPlan) usage.set(p.inputIndex, (usage.get(p.inputIndex) ?? 0) + 1);
  const splitLabels = new Map();
  const splitCursor = new Map();
  for (const [idx, count] of usage) {
    if (count <= 1) continue;
    const labels = Array.from({ length: count }, (_, k) => `as${idx}${k}`);
    chains.push(`[${idx}:a]asplit=${count}${labels.map((l) => `[${l}]`).join('')}`);
    splitLabels.set(idx, labels);
    splitCursor.set(idx, 0);
  }

  for (const plan of audioPlan) {
    const { clip, vol, inputIndex } = plan;
    let head;
    if (splitLabels.has(inputIndex)) {
      const k = splitCursor.get(inputIndex);
      head = `[${splitLabels.get(inputIndex)[k]}]`;
      splitCursor.set(inputIndex, k + 1);
    } else {
      head = `[${inputIndex}:a]`;
    }
    const start = f(clip.start);
    // 音频不能像画面那样分段变速，速度曲线取平均（画面才是逐段精确的）
    const speed = clip.speedRamp
      ? Math.max(0.5, Math.min(2, (clip.speedRamp.from + clip.speedRamp.to) / 2))
      : (clip.speed || 1);
    const srcIn = f(clip.in ?? 0);
    const srcDur = f(clip.duration * speed);
    const label = `a${aIndex++}`;
    const fade = [];
    if (clip.fadeIn) fade.push(`afade=t=in:st=0:d=${f(clip.fadeIn)}`);
    if (clip.fadeOut) fade.push(`afade=t=out:st=${f(Math.max(0, clip.duration - clip.fadeOut))}:d=${f(clip.fadeOut)}`);
    // 音量：有关键帧就按时间插值，否则固定值
    const vk = Array.isArray(clip.volumeKeys) ? clip.volumeKeys : [];
    let volPart = `volume=${f(vol)}:`;
    if (vk.length >= 2) {
      let expr = String(f(vk[vk.length - 1].v));
      for (let i = vk.length - 1; i > 0; i -= 1) {
        const a = vk[i - 1]; const b = vk[i];
        const span = (b.t - a.t) || 1;
        expr = `if(lt(t,${f(b.t)}),${f(a.v)}+(${f(b.v)}-${f(a.v)})*(t-${f(a.t)})/${f(span)},${expr})`;
      }
      volPart = `volume='${expr}':eval=frame`;
    } else if (vk.length === 1) {
      volPart = `volume=${f(vk[0].v)}`;
    }
    chains.push(
      `${head}atrim=start=${srcIn}:duration=${srcDur},asetpts=PTS-STARTPTS,` +
      `${speed !== 1 ? `atempo=${Math.min(2, Math.max(0.5, speed))},` : ''}` +
      `${volPart},adelay=${Math.round(start * 1000)}|${Math.round(start * 1000)}` +
      `${fade.length ? ',' + fade.join(',') : ''}[${label}]`,
    );
    if (clip.duck) musicLabels.push(label);
    else voiceLabels.push(label);
  }

  const mixOf = (labels, out) => {
    if (!labels.length) return null;
    if (labels.length === 1) {
      chains.push(`[${labels[0]}]anull[${out}]`);
    } else {
      chains.push(`${labels.map((l) => `[${l}]`).join('')}amix=inputs=${labels.length}:duration=longest:normalize=0[${out}]`);
    }
    return out;
  };

  const music = mixOf(musicLabels, 'mus');
  const voice = mixOf(voiceLabels, 'vox');

  if (music && voice) {
    // 闪避：人声当 sidechain，配乐被压下去再回来
    // sidechain 必须铺满全长，否则旁白一结束，压缩器就没输出，配乐会跟着断
    chains.push(`[${voice}]apad=whole_dur=${duration},asplit=2[voxA][voxB]`);
    chains.push(`[${music}][voxA]sidechaincompress=threshold=0.03:ratio=8:attack=80:release=450:level_sc=1.5[musd]`);
    // apad 必须给有限时长：无限补 + atrim 会产出乱七八糟的 DTS，编码永远不结束
    chains.push(`[musd][voxB]amix=inputs=2:duration=longest:normalize=0,apad=whole_dur=${duration}[aud]`);
  } else if (music || voice) {
    const only = music ?? voice;
    chains.push(`[${only}]apad=whole_dur=${duration}[aud]`);
  } else {
    chains.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${duration}[aud]`);
  }

  // 输入：静态图蒙版要 -loop 1 才能陪跑整段；会动的遮罩是视频，正常读
  for (const [i, src] of inputs.entries()) {
    const stillMask = maskInputs.has(i) && /\.(png|jpe?g|webp|bmp)$/i.test(String(src));
    if (stillMask) args.push('-loop', '1', '-framerate', String(fps), '-i', src);
    else args.push('-i', src);
  }

  // 输入序号后面才是 filter，占位符在下面替换
  const imageMode = opts.imageAt !== undefined && opts.imageAt !== null;
  const at = Number(opts.imageAt) || 0;
  const filter = imageMode
    // 单帧模式：在图里裁出这一帧再重设时间戳（输出 -ss 会和滤镜链打架，画出来是黑的）
    ? `${chains.join(';')};[${current}]format=yuv420p,trim=start=${f(at)}:end=${f(at + 0.05)},setpts=PTS-STARTPTS[vout];[aud]anullsink`
    : `${chains.join(';')};[${current}]format=yuv420p[vout]`;
  args.push('-filter_complex', filter);

  if (imageMode) {
    args.push('-map', '[vout]', '-frames:v', '1', '-update', '1', '-y');
    args.push(outputPath);
    return { args, inputs, output: outputPath };
  }

  args.push('-map', '[vout]', '-map', '[aud]');
  args.push('-r', String(fps));
  // 编码器：auto 优先硬件（NVENC/QSV/AMF），没检测到就 CPU
  const enc = pickEncoderArgs(opts.codec ?? 'cpu');
  args.push(...enc.args);
  args.push('-c:a', 'aac', '-b:a', '192k', '-t', String(duration), '-movflags', '+faststart');
  args.push(outputPath);

  return { args, inputs, output: outputPath };
}

/** 父级变换 × 子级变换 */
function composeTransform(parent, child) {
  const p = parent ?? {};
  const c = child ?? {};
  return {
    x: (p.x ?? 0) + (c.x ?? 0),
    y: (p.y ?? 0) + (c.y ?? 0),
    scale: (p.scale ?? 1) * (c.scale ?? 1),
    rotate: (p.rotate ?? 0) + (c.rotate ?? 0),
    opacity: (p.opacity ?? 1) * (c.opacity ?? 1),
  };
}

/**
 * 出片前把嵌套序列摊平：序列片段 → 子片段（按父窗口裁剪，变换相乘）
 * 这样后面的滤镜链完全不用知道"序列"的存在
 */
export function flattenProject(project, depth = 0) {
  if (depth > 3) return project;
  const sequences = project.sequences ?? [];
  if (!sequences.length) return project;

  const out = { ...project, tracks: project.tracks.map((t) => ({ ...t, clips: [] })) };
  const textTrack = out.tracks.find((t) => t.kind === 'text');
  const audioTrack = out.tracks.find((t) => t.kind === 'audio');

  const expand = (seq, parentClip, destTrack, level) => {
    const windowStart = parentClip.in ?? 0;
    const windowEnd = windowStart + parentClip.duration;
    for (const st of seq.tracks) {
      for (const child of st.clips) {
        const cs = Math.max(child.start, windowStart);
        const ce = Math.min(child.start + child.duration, windowEnd);
        if (ce - cs < 0.05) continue;

        const nc = {
          ...child,
          id: `${parentClip.id}-${child.id}`,
          start: Math.round((parentClip.start + (cs - windowStart)) * 1000) / 1000,
          in: Math.round(((child.in ?? 0) + (cs - child.start)) * 1000) / 1000,
          duration: Math.round((ce - cs) * 1000) / 1000,
          transform: composeTransform(parentClip.transform, child.transform),
        };

        if (nc.kind === 'sequence' && level < 3) {
          const inner = sequences.find((s) => s.id === nc.sequenceId);
          const target = st.kind === 'audio' ? audioTrack : destTrack;
          if (inner && target) expand(inner, nc, target, level + 1);
          continue;
        }
        if (nc.kind === 'sequence') continue;

        const target = nc.kind === 'text' ? textTrack : (st.kind === 'audio' ? audioTrack : destTrack);
        if (target) target.clips.push(nc);
      }
    }
  };

  for (const track of project.tracks) {
    const dest = out.tracks.find((t) => t.id === track.id);
    for (const clip of track.clips) {
      if (clip.kind !== 'sequence') {
        dest.clips.push(clip);
        continue;
      }
      const seq = sequences.find((s) => s.id === clip.sequenceId);
      if (seq) expand(seq, clip, dest, 0);
    }
  }
  for (const t of out.tracks) t.clips.sort((a, b) => a.start - b.start);
  return out;
}

/** 执行导出，进度按 out_time 回调 */
export async function runExport(projectInput, outputPath, onProgress, opts = {}) {
  const project = flattenProject(projectInput);
  mkdirSync(EXPORT_ROOT, { recursive: true });
  const workDir = join(EXPORT_ROOT, `.work-${Date.now().toString(36)}`);
  mkdirSync(workDir, { recursive: true });   // 遮罩图要写进来，必须先建目录

  // 先探测哪些源真的有音轨
  const sources = new Set();
  for (const track of project.tracks) {
    for (const clip of track.clips) if (clip.src) sources.add(clip.src);
  }
  const audioSources = new Set();
  for (const src of sources) {
    if (await probeHasAudio(src)) audioSources.add(src);
  }

  // 有蒙版的片段先生成遮罩图
  const maskPaths = new Map();
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      if (!clip.mask || clip.mask.type === 'none') continue;
      // 手画多边形：用客户端上传的遮罩 PNG；服务端的 geq 生成只支持圆形/矩形
    // 圆/矩形带位置跟踪时，生成一段随时间移动的遮罩视频
    let file = null;
    if (clip.mask.type === 'polygon') {
      file = clip.mask.file && existsSync(clip.mask.file) ? clip.mask.file : null;
    } else if (Array.isArray(clip.mask.track) && clip.mask.track.length >= 2) {
      file = await generateTrackedMask(clip, project.width, project.height, workDir, project.fps);
    } else {
      file = await generateMask(clip, project.width, project.height, workDir);
    }
      if (file) maskPaths.set(clip.id, file);
    }
  }

  const { args } = buildExportArgs(project, outputPath, workDir, audioSources, maskPaths, opts);

  return new Promise((resolve) => {
    const child = spawn(FFMPEG, args, { windowsHide: true });
    let stderr = '';
    let out = '';
    let cancelled = false;
    const handle = { kill: () => { cancelled = true; try { child.kill(); } catch { /* 忽略 */ } } };
    if (opts?.jobId) runningExports.set(opts.jobId, handle);
    const cleanup = () => { if (opts?.jobId) runningExports.delete(opts.jobId); };
    child.stdout.on('data', (d) => {
      out += d.toString();
      const m = /out_time_ms=(\d+)/g;
      let last = null;
      let hit;
      while ((hit = m.exec(out))) last = hit;
      if (last) {
        const t = Number(last[1]) / 1_000_000;
        onProgress?.(Math.min(1, t / project.duration), t);
      }
    });
    child.stderr.on('data', (d) => { stderr = (stderr + d.toString()).slice(-4000); });
    child.on('error', (e) => { cleanup(); resolve({ ok: false, error: e.message }); });
    child.on('close', (code) => {
      cleanup();
      if (cancelled) {
        try { if (existsSync(outputPath)) rmSync(outputPath); } catch { /* 半截文件删不掉就算了 */ }
        resolve({ ok: false, cancelled: true, error: '已取消' });
      } else if (code === 0 && existsSync(outputPath)) {
        resolve({ ok: true, output: outputPath });
      } else {
        resolve({ ok: false, error: stderr.slice(-1200) || `ffmpeg 退出码 ${code}` });
      }
    });
  });
}




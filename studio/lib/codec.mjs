import * as P from './paths.mjs';
// 编码器：检测硬件编码是否真的能用，给出 ffmpeg 参数
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// 不 import export.mjs：两边互相引会形成循环依赖
const FFMPEG = P.FFMPEG;

let cached = null;

/** 列出来的硬件编码器（不一定真能用） */
function listedEncoders() {
  try {
    const r = spawnSync(FFMPEG, ['-hide_banner', '-encoders'], { encoding: 'utf8', windowsHide: true });
    const out = `${r.stdout ?? ''}\n${r.stderr ?? ''}`;
    return {
      nvenc: /\bh264_nvenc\b/.test(out),
      qsv: /\bh264_qsv\b/.test(out),
      amf: /\bh264_amf\b/.test(out),
    };
  } catch {
    return { nvenc: false, qsv: false, amf: false };
  }
}

/** 真编一帧才知道硬件可用（有些机器列了但没有驱动/显卡） */
export function probeEncoder(name) {
  const dir = mkdtempSync(join(tmpdir(), 'aijian-enc-'));
  const out = join(dir, 'probe.mp4');
  try {
    const args = ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:d=0.2:r=15'];
    if (name === 'h264_nvenc') args.push('-c:v', 'h264_nvenc', '-preset', 'p4');
    else if (name === 'h264_qsv') args.push('-c:v', 'h264_qsv');
    else if (name === 'h264_amf') args.push('-c:v', 'h264_amf');
    else args.push('-c:v', 'libx264', '-preset', 'ultrafast');
    args.push(out);
    const r = spawnSync(FFMPEG, args, { encoding: 'utf8', windowsHide: true, timeout: 30000 });
    return r.status === 0;
  } catch {
    return false;
  } finally {
    try { rmSync(dir, { recursive: true, force: true }); } catch { /* 无所谓 */ }
  }
}

/**
 * 检测一次并缓存
 * @returns {{nvenc:boolean, qsv:boolean, amf:boolean, usable:boolean, name:string}}
 */
export function detectEncoders({ force = false } = {}) {
  if (cached && !force) return cached;
  const listed = listedEncoders();
  const order = ['h264_nvenc', 'h264_qsv', 'h264_amf'];
  let name = '';
  for (const enc of order) {
    const key = enc === 'h264_nvenc' ? 'nvenc' : enc === 'h264_qsv' ? 'qsv' : 'amf';
    if (!listed[key]) continue;
    if (probeEncoder(enc)) { name = enc; break; }
  }
  cached = { ...listed, usable: Boolean(name), name };
  return cached;
}

/** 硬件编码的 ffmpeg 参数（失败时调用方回退到 libx264） */
export function encoderArgs(name) {
  if (name === 'h264_nvenc') {
    return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-tune', 'hq', '-rc', 'vbr', '-cq', '22', '-b:v', '0'];
  }
  if (name === 'h264_qsv') return ['-c:v', 'h264_qsv', '-global_quality', '22'];
  if (name === 'h264_amf') return ['-c:v', 'h264_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', '22', '-qp_p', '22'];
  return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20'];
}

/** 生成编码参数：auto 用硬件（没检测到就 CPU），cpu 强制软件编码 */
export function pickEncoderArgs(mode = 'cpu') {
  if (mode !== 'auto') return { args: encoderArgs(''), hw: false, name: 'libx264' };
  const info = detectEncoders();
  if (!info.usable) return { args: encoderArgs(''), hw: false, name: 'libx264' };
  return { args: encoderArgs(info.name), hw: true, name: info.name };
}

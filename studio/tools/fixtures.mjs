// 生成演示/测试用的样板素材（可重复执行）
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';

const FFMPEG = 'E:\\ai剪辑\\ADu Director\\resources\\resources\\motion-toolchain\\win32-x64\\ffmpeg\\bin\\ffmpeg.exe';
const W = 'E:\\ai剪辑\\studio\\.work';

mkdirSync(W, { recursive: true });

const run = (args) => {
  const r = spawnSync(FFMPEG, ['-y', '-v', 'error', ...args], { windowsHide: true });
  if (r.status !== 0) console.error('生成失败:', args.join(' '), r.stderr?.toString().slice(0, 200));
};

// 三色镜头素材
if (!existsSync(`${W}\\shots.mp4`)) {
  run(['-f', 'lavfi', '-i', 'color=c=red:s=640x360:d=3:r=30',
    '-f', 'lavfi', '-i', 'color=c=green:s=640x360:d=3:r=30',
    '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:d=3:r=30',
    '-filter_complex', '[0:v][1:v][2:v]concat=n=3:v=1:a=0[v]', '-map', '[v]',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', `${W}\\shots.mp4`]);
  console.log('shots.mp4');
}

// 120 BPM 点击音
if (!existsSync(`${W}\\click120.wav`)) {
  run(['-f', 'lavfi', '-i', "aevalsrc=0.9*sin(2*PI*800*t)*exp(-45*mod(t\\,0.5)):d=8:s=44100",
    '-c:a', 'pcm_s16le', `${W}\\click120.wav`]);
  console.log('click120.wav');
}

// 3 秒 440Hz 音乐
if (!existsSync(`${W}\\music.wav`)) {
  run(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=3:sample_rate=44100', '-c:a', 'pcm_s16le', `${W}\\music.wav`]);
  console.log('music.wav');
}

// 语音（需要 Windows SAPI）
if (!existsSync(`${W}\\speech.wav`)) {
  const ps = spawnSync('powershell', ['-NoProfile', '-Command', `
    Add-Type -AssemblyName System.Speech
    $s = New-Object System.Speech.Synthesis.SpeechSynthesizer
    $s.SetOutputToWaveFile("${W}\\speech.wav")
    $s.Speak("大家好，这是一段测试语音。今天我们来讲讲大海为什么是蓝色的。")
    $s.Dispose()
  `], { windowsHide: true });
  if (ps.status === 0) console.log('speech.wav'); else console.error('SAPI 不可用，跳过语音素材');
}

if (existsSync(`${W}\\speech.wav`) && !existsSync(`${W}\\speech-video.mp4`)) {
  run(['-f', 'lavfi', '-i', 'color=c=0x1b2733:s=1280x720:d=9:r=30',
    '-i', `${W}\\speech.wav`, '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac',
    `${W}\\speech-video.mp4`]);
  console.log('speech-video.mp4');
}

console.log('样板素材就绪：', W);

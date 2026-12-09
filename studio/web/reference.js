const $ = (s) => document.querySelector(s);

let lastBrief = '';

const post = async (path, body) => {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body ?? {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
};

function fact(label, value, tone = '') {
  const div = document.createElement('div');
  div.className = `fact ${tone}`;
  div.innerHTML = `<span class="k">${label}</span><span class="v">${value}</span>`;
  return div;
}

async function analyze() {
  const path = refPathValue();
  if (!path) return;
  $('#refEmpty').innerHTML = '<p>正在体检…</p>';
  $('#refEmpty').hidden = false;
  $('#refMain').hidden = true;

  try {
    const { result, brief } = await post('/api/reference/analyze', { path });
    lastBrief = brief;

    $('#refEmpty').hidden = true;
    $('#refMain').hidden = false;
    $('#refName').textContent = path.split(/[\\/]/).pop();
    $('#refMeta').textContent = path;

    const p = result.probe ?? {};
    const c = result.cuts ?? {};
    const bands = result.sharp ?? [];
    const box = $('#refFacts');
    box.innerHTML = '';
    box.append(
      fact('画布', `${p.width}×${p.height}`),
      fact('帧率', `${p.fpsRaw ?? p.fps}`),
      fact('时长', `${Number(p.duration ?? 0).toFixed(3)}s`),
      fact('帧数', String(p.frames ?? '?')),
      fact('切点判读', c.verdict ?? '?', c.verdict === 'every-frame-change' ? 'warn' : ''),
      fact('逐帧中位 / p95', `${c.frameDiff?.medianMae ?? '?'} / ${c.frameDiff?.p95Mae ?? '?'}`),
      fact('音轨', p.audio ? `${p.audio.codec} ${p.audio.sampleRate}Hz ${p.audio.channels}ch` : '无'),
    );
    if (bands.length) {
      box.append(fact('清晰带', bands.map((b) => b.bandFraction.join('–')).join('  ')));
      if (result.bandStable !== null) {
        box.append(fact('清晰带稳定度', result.bandStable.toFixed(3), result.bandStable > 0.05 ? 'warn' : 'ok'));
      }
    }

    $('#refBrief').textContent = brief;
    try {
      localStorage.setItem('aijian.lastRef', JSON.stringify({ path, brief, at: Date.now() }));
    } catch { /* 存不下就下次重跑 */ }
  } catch (e) {
    $('#refEmpty').innerHTML = `<p>分析失败：${escapeHtml(e.message)}</p>`;
    $('#refEmpty').hidden = false;
  }
}

async function region() {
  const path = refPathValue();
  const roi = $('#refRoi').value.trim();
  if (!path || !roi) return;
  const parts = roi.split(',').map(Number);
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) {
    $('#refRegionOut').innerHTML = '<p class="hint">roi 要写成 x,y,w,h</p>';
    return;
  }
  $('#refRegionOut').innerHTML = '<p class="hint">正在量…</p>';
  try {
    const r = await post('/api/reference/region', { path, roi: parts, options: { fps: 30 } });
    $('#refRegionOut').innerHTML = `
      <div class="ref-facts" style="margin-top:14px">
        <div class="fact"><span class="k">区域</span><span class="v">${roi}</span></div>
        <div class="fact"><span class="k">平均差异</span><span class="v">${r.meanMae}</span></div>
        <div class="fact"><span class="k">变化帧占比</span><span class="v">${(r.changedRatio * 100).toFixed(1)}%</span></div>
        <div class="fact"><span class="k">样本</span><span class="v">${r.samples}</span></div>
      </div>`;
  } catch (e) {
    $('#refRegionOut').innerHTML = `<p class="hint">量的失败：${escapeHtml(e.message)}</p>`;
  }
}

async function scaffold() {
  const path = refPathValue();
  if (!path) return;
  const btn = $('#refScaffold');
  const withAsr = $('#refAsr')?.checked ?? false;
  btn.disabled = true;
  btn.textContent = withAsr ? '识别台词 + 生成中…' : '生成中…';
  try {
    const r = await post('/api/reference/scaffold', { path, asr: withAsr });
    const capLine = r.captions ? `\n字幕：${r.captions} 条（已写进页面，另存 assets/captions.srt）` : '';
    $('#refBrief').textContent = `${lastBrief}\n\n工程已生成：${r.dir}${capLine}\n文件：${r.files.join(' · ')}`;
    const el = document.createElement('div');
    el.className = 'ref-facts';
    el.style.marginTop = '14px';
    el.innerHTML = `
      <div class="fact ok"><span class="k">工程目录</span><span class="v" style="word-break:break-all">${escapeHtml(r.dir)}</span></div>
      <div class="fact"><span class="k">画布</span><span class="v">${r.spec.width}×${r.spec.height}</span></div>
      <div class="fact"><span class="k">帧率 / 时长</span><span class="v">${r.spec.fps}fps / ${r.spec.duration}s</span></div>
    `;
    $('#refRegionOut').innerHTML = '';
    $('#refRegionOut').append(el);
  } catch (e) {
    $('#refBrief').textContent = `${lastBrief}\n\n生成失败：${e.message}`;
  } finally {
    btn.disabled = false;
    btn.textContent = '生成工程骨架';
  }
}
// 参考片 + AI：把体检数据和台词交给模型，产出一份「复刻方案」
async function aiPlan() {
  const path = refPathValue();
  if (!path) {
    $('#refBrief').textContent = '先在左边填参考片的完整路径。';
    return;
  }
  const btn = $('#refPlan');
  const old = btn.textContent;
  const withAsr = $('#refAsr')?.checked ?? true;
  const withVision = $('#refVision')?.checked ?? false;
  const visionProviderId = withVision ? ($('#refVisionProvider')?.value || undefined) : undefined;
  btn.disabled = true;
  btn.textContent = withVision ? 'AI 拆解中（识别台词 + 看画面）…' : (withAsr ? 'AI 拆解中（先识别台词）…' : 'AI 拆解中…');
  $('#refRegionOut').innerHTML = '<p class="hint">正在把镜头表和台词交给模型…首次会先跑一次语音识别，看画面还要逐镜抽帧，可能要等一会儿。</p>';
  try {
    const r = await post('/api/reference/plan', { path, asr: withAsr, vision: withVision, visionProviderId });
    renderPlan(r);
    const notes = [];
    notes.push(r.cues?.length ? `台词 ${r.cues.length} 句` : '未带台词');
    notes.push(r.frames?.length ? `看了 ${r.frames.length} 帧画面${r.visionProviderId ? `（${r.visionProviderId}）` : ''}` : (r.visionError ? `看画面失败：${r.visionError}` : '未看画面'));
    if (r.asrError) notes.push(`语音识别失败：${r.asrError}`);
    $('#refBrief').textContent = `${lastBrief}\n\nAI 拆解完成 · ${notes.join(' · ')} · 模型 ${r.providerId ?? '默认'}`;
  } catch (e) {
    $('#refBrief').textContent = `${lastBrief}\n\nAI 拆解失败：${e.message}`;
    $('#refRegionOut').innerHTML = `<p class="hint">${escapeHtml(e.message)}</p>`;
  } finally {
    btn.disabled = false;
    btn.textContent = old;
  }
}

function renderPlan(r) {
  const p = r.plan ?? {};
  const esc = escapeHtml;
  const num = (v) => (v == null || v === '' ? '—' : String(v));
  const rows = (p.structure ?? []).map((s) => `
    <div class="fact"><span class="k">${num(s.from)}–${num(s.to)}s · ${esc(String(s.role ?? ''))}</span>
      <span class="v">${esc(String(s.how ?? ''))}</span></div>`).join('');
  const shots = (p.replicate ?? []).map((s, i) => `
    <div class="fact"><span class="k">镜头 ${i + 1} · ${num(s.at)}s +${num(s.dur)}s</span>
      <span class="v">${esc(String(s.shots ?? ''))}${s.source ? ` · <em>${esc(String(s.source))}</em>` : ''}${s.note ? `<br /><span class="hint">${esc(String(s.note))}</span>` : ''}</span></div>`).join('');
  const risks = (p.risks ?? []).map((x) => `<li>${esc(String(x))}</li>`).join('');
  const html = `
    <div class="ref-facts ref-list" style="margin-top:14px">
      <div class="fact ok"><span class="k">${esc(String(p.genre ?? '判断'))}</span><span class="v">${esc(String(p.summary ?? ''))}</span></div>
      <div class="fact"><span class="k">节奏</span><span class="v">平均每镜 ${num(p.pace?.avgCut)}s${p.pace?.bpm ? ` · ${num(p.pace.bpm)} BPM` : ''}${p.pace?.note ? ` · ${esc(String(p.pace.note))}` : ''}</span></div>
      <div class="fact"><span class="k">字幕建议</span><span class="v">${num(p.subtitle?.size)}px · y ${num(p.subtitle?.y)} · ${esc(String(p.subtitle?.style ?? 'box'))}${p.subtitle?.note ? ` · ${esc(String(p.subtitle.note))}` : ''}</span></div>
    </div>
    ${rows ? `<h3 class="hint" style="margin:16px 0 6px">结构</h3><div class="ref-facts ref-list">${rows}</div>` : ''}
    ${shots ? `<h3 class="hint" style="margin:16px 0 6px">复刻分镜（${p.replicate.length} 段）</h3><div class="ref-facts ref-list">${shots}</div>` : ''}
    ${risks ? `<h3 class="hint" style="margin:16px 0 6px">容易翻车的点</h3><ul class="hint">${risks}</ul>` : ''}
  `;
  $('#refRegionOut').innerHTML = html;
  const el = document.createElement('button');
  el.className = 'ghost';
  el.style.marginTop = '12px';
  el.textContent = '把这份方案带进对话';
  el.addEventListener('click', () => {
    const text = [
      `参考片复刻方案（${p.genre ?? ''}）`,
      p.summary ?? '',
      ...(p.replicate ?? []).map((s, i) => `${i + 1}. ${num(s.at)}s +${num(s.dur)}s：${s.shots ?? ''}${s.subtitle ? `｜字幕：${s.subtitle}` : ''}`),
      ...((p.risks ?? []).length ? ['注意：', ...p.risks.map((x) => `· ${x}`)] : []),
    ].join('\n');
    const input = document.querySelector('#input');
    if (!input) return;
    input.value = text;
    input.dispatchEvent(new Event('input'));
    window.__home?.showView?.('chat');
    input.focus();
  });
  $('#refRegionOut').append(el);
}

// 参考片 → ai剪 自己的时间线工程：按镜头切好铺进轨道，直接进剪辑台改
async function toTimeline() {
  const path = refPathValue();
  if (!path) {
    $('#refBrief').textContent = '先在左边填参考片的完整路径。';
    return;
  }
  const btn = $('#refTimeline');
  const old = btn.textContent;
  btn.disabled = true;
  btn.textContent = '切分中…';
  try {
    const r = await post('/api/reference/timeline', { path });
    $('#refBrief').textContent = `${lastBrief}\n\n已建工程 ${r.id}：${r.clips} 个镜头，总长 ${r.duration}s。正在进剪辑台…`;
    location.hash = '#timeline/' + r.id;
    location.reload();
  } catch (e) {
    $('#refBrief').textContent = `${lastBrief}\n\n切进时间线失败：${e.message}`;
    btn.disabled = false;
    btn.textContent = old;
  }
}

function toChat() {
  if (!lastBrief) return;
  const input = document.querySelector('#input');
  if (!input) return;
  input.value = lastBrief;
  input.dispatchEvent(new Event('input'));
  window.__home?.showView?.('chat');
  input.focus();
}

// Windows「复制为路径」会带引号（还有全角引号），直接丢给 ffprobe 会 Invalid argument
function refPathValue() {
  return $('#refPath').value.trim().replace(/^["'\u201c\u201d\u300c\u300d]+|["'\u201c\u201d\u300c\u300d]+$/g, '').trim();
}

// Electron 32 起 File.path 没了，真实路径只能从 preload 的 webUtils 拿
function filePathOf(file) {
  if (!file) return '';
  try {
    return window.aijian?.pathForFile?.(file) || file.path || '';
  } catch {
    return file.path || '';
  }
}

// 没有真实路径（比如用浏览器开 http://127.0.0.1:7717）时，把文件传到服务端，用落地那份分析
async function uploadForAnalyze(file) {
  const res = await fetch(`/api/media/upload?name=${encodeURIComponent(file.name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: await file.arrayBuffer(),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.path) throw new Error(data.error ?? `上传失败 HTTP ${res.status}`);
  return data.path;
}

// 拖进来 / 选进来一个文件：有路径直接分析，没路径先上传再分析
async function openFile(file) {
  if (!file) return;
  const p = filePathOf(file);
  if (p) {
    $('#refPath').value = p;
    $('#refPath').dispatchEvent(new Event('input'));
    await analyze();
    return;
  }
  $('#refEmpty').innerHTML = `<p>正在读取「${escapeHtml(file.name)}」…</p>`;
  $('#refEmpty').hidden = false;
  $('#refMain').hidden = true;
  try {
    $('#refPath').value = await uploadForAnalyze(file);
    await analyze();
  } catch (e) {
    $('#refEmpty').innerHTML = `<p>读取失败：${escapeHtml(e.message)}</p>`;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

window.__reference = { openFile };

// 视觉模型：默认挑一个能看图的（Kimi 这类），名字看不出来的会标出来
async function loadVisionProviders() {
  const sel = $('#refVisionProvider');
  if (!sel) return;
  try {
    const s = await (await fetch('/api/state')).json();
    const list = (s.providers ?? []).filter((p) => p.kind !== 'mock');
    sel.innerHTML = '';
    for (const p of list) {
      const o = document.createElement('option');
      o.value = p.id;
      o.textContent = p.vision ? String(p.label ?? p.id) : `${p.label ?? p.id}（没标看图）`;
      sel.append(o);
    }
    const first = list.find((p) => p.vision) ?? list[0];
    if (first) sel.value = first.id;
    if (!list.some((p) => p.vision)) {
      sel.title = '没有标记为「能看图」的模型：看画面会退回纯文本方案';
    }
  } catch { /* 取不到就留空，服务端会自己挑 */ }
}

const visionToggle = $('#refVision');
if (visionToggle) {
  visionToggle.addEventListener('change', () => {
    const sel = $('#refVisionProvider');
    if (sel) sel.disabled = !visionToggle.checked;
  });
}
loadVisionProviders();

$('#refAnalyze').addEventListener('click', analyze);
$('#refTimeline').addEventListener('click', toTimeline);
$('#refTimeline2')?.addEventListener('click', toTimeline);
$('#refPick')?.addEventListener('click', () => $('#refFile').click());
$('#refFile')?.addEventListener('change', (e) => {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (f) openFile(f);
});

// 直接把视频拖进参考片页：读路径 + 自动分析
const refView = document.querySelector('#view-reference');
if (refView) {
  refView.addEventListener('dragover', (e) => { e.preventDefault(); refView.classList.add('drop-hot'); });
  refView.addEventListener('dragleave', () => refView.classList.remove('drop-hot'));
  refView.addEventListener('drop', async (e) => {
    e.preventDefault();
    refView.classList.remove('drop-hot');
    const files = [...(e.dataTransfer?.files ?? [])];
    const media = files.find((f) => /\.(mp4|mov|mkv|m4v|webm|avi|flv|ts|mp3|wav|m4a|aac|flac)$/i.test(f.name)) ?? files[0];
    if (media) await openFile(media);
  });
}
$('#refRegion').addEventListener('click', region);
$('#refToChat').addEventListener('click', toChat);
$('#refScaffold').addEventListener('click', scaffold);
$('#refPlan')?.addEventListener('click', aiPlan);
$('#refPath').addEventListener('keydown', (e) => { if (e.key === 'Enter') analyze(); });

  // 没填路径时「分析 / 直接切进时间线」置灰（以前点了才报错）
  const syncRefButtons = () => {
    const has = Boolean(($('#refPath')?.value ?? '').trim());
    for (const sel of ['#refAnalyze', '#refTimeline2']) {
      const b = $(sel);
      if (!b) continue;
      b.disabled = !has;
      b.title = has ? '' : '先选一个参考片，或把路径粘进来';
    }
  };
  $('#refPath').addEventListener('input', syncRefButtons);
  syncRefButtons();

  // 上次分析过的参考片：给个一键重跑，省得每次重新找文件
  const paintLastRef = () => {
    const box = $('#refEmpty');
    if (!box) return;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('aijian.lastRef') ?? 'null'); } catch { saved = null; }
    box.querySelector('.ref-last')?.remove();
    if (!saved?.path) return;
    const line = document.createElement('div');
    line.className = 'ref-last';
    const name = String(saved.path).split(/[\\/]/).pop();
    const when = new Date(saved.at).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    line.innerHTML = `<span>上次分析：<b>${name}</b> · ${when}</span>`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ghost small';
    btn.textContent = '重新分析';
    btn.addEventListener('click', () => {
      const el = $('#refPath');
      if (!el) return;
      el.value = saved.path;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      analyze();
    });
    line.append(btn);
    box.append(line);
  };
  paintLastRef();
  window.__paintLastRef = paintLastRef;

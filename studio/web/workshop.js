const $ = (s) => document.querySelector(s);

const STEPS = [
  { key: 'new', label: '① 建实例' },
  { key: 'setup', label: '② 运行依赖' },
  { key: 'plan', label: '③ 编排' },
  { key: 'approve-plan', label: '签收方案' },
  { key: 'prepare', label: '④ 准备工程' },
  { key: 'preview', label: '⑤ 预览' },
  { key: 'approve-preview', label: '签收预览' },
  { key: 'render', label: '⑥ 出片（约 5–8 分钟）' },
];

const ws = { session: null, draft: null, done: new Set(), busy: false };

async function api(url, options) {
  const res = await fetch(url, options);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data;
}

function logLine(text) {
  const el = $('#stepLog');
  el.textContent = `${new Date().toLocaleTimeString()}  ${text}\n` + el.textContent;
}

/* ── 包列表 ─────────────────────────────── */
async function loadList() {
  const box = $('#tplList');
  try {
    const { packages } = await api('/api/templates');
    if (!packages.length) {
      box.innerHTML = '<p class="hint">没找到 .motion。把包放进「下载」或 ADuDir 的模板目录，或在上方粘贴路径。</p>';
      return;
    }
    box.innerHTML = '';
    for (const p of packages) {
      const item = document.createElement('div');
      item.className = 'tpl-list-item';
      item.innerHTML = `<div class="nm">${escapeHtml(p.name)}</div><div class="mt">${p.sizeMB} MB · ${new Date(p.mtime).toLocaleDateString()}</div>`;
      item.addEventListener('click', () => open(p.path));
      box.append(item);
    }
  } catch (e) {
    box.innerHTML = `<p class="hint">读取失败：${escapeHtml(e.message)}</p>`;
  }
}

/* ── 打开包 ─────────────────────────────── */
async function open(path) {
  if (ws.busy) return;
  ws.busy = true;
  $('#tplEmpty').innerHTML = '<p>正在解包、读身份与参数表…</p>';
  try {
    const view = await api('/api/template/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path }),
    });
    ws.session = view;
    ws.done = new Set();
    $('#tplEmpty').hidden = true;
    $('#tplMain').hidden = false;
    $('#tplName').textContent = view.name;
    const id = view.identity ?? {};
    $('#tplMeta').textContent = [
      id.templateSlug ?? id.templateId ?? '',
      id.templateVersion ? `v${id.templateVersion}` : '',
      id.protection ? `protection: ${id.protection}` : '',
      view.schema ? '参数表已读' : '没有参数表',
    ].filter(Boolean).join(' · ');

    ws.draft = structuredClone(view.preset ?? {});
    if (!ws.draft || typeof ws.draft !== 'object') ws.draft = {};
    buildForm(view.schema, ws.draft);
    renderSteps();
    renderStills([]);
    $('#videoBox').innerHTML = '';
    $('#stepLog').textContent = '';
    logLine(`已打开 ${view.name}`);

    await resumeRunningJob();
  } catch (e) {
    $('#tplEmpty').innerHTML = `<p>打不开：${escapeHtml(e.message)}</p><input id="tplPath" type="text" placeholder="或者直接粘贴 .motion 的完整路径" />`;
  } finally {
    ws.busy = false;
  }
}

/* ── 刷新后接回正在跑的作业 ─────────────── */
async function resumeRunningJob() {
  if (!ws.session) return;
  try {
    const { jobs } = await api(`/api/template/${ws.session.id}/jobs`);
    const running = (jobs ?? []).find((j) => j.status === 'running');
    if (!running) return;
    const step = STEPS.find((s) => s.key === running.step) ?? { key: running.step, label: running.label };
    logLine(`接回正在跑的「${step.label}」`);
    ws.busy = true;
    renderSteps();
    await followJob(running.id, step);
    ws.busy = false;
    renderSteps();
  } catch { /* 没有作业就忽略 */ }
}

/* ── 表单 ───────────────────────────────── */
function buildForm(schema, draft) {
  const box = $('#paramsForm');
  box.innerHTML = '';
  if (!schema?.properties) {
    box.innerHTML = '<p class="hint">这个包没有公开的参数表，只能用示例值出片。</p>';
    return;
  }
  renderObject(box, schema, draft);
}

function labelOf(key, spec) {
  return spec.title ?? key;
}

function renderObject(container, schema, target) {
  for (const [key, spec] of Object.entries(schema.properties ?? {})) {
    target[key] = target[key] ?? defaultFor(spec);
    renderField(container, key, spec, target);
  }
}

function defaultFor(spec) {
  if (spec.default !== undefined) return spec.default;
  if (spec.enum?.length) return spec.enum[0];
  if (spec.type === 'string') return '';
  if (spec.type === 'number' || spec.type === 'integer') return spec.minimum ?? 0;
  if (spec.type === 'boolean') return false;
  if (spec.type === 'array') {
    const n = spec.minItems ?? 0;
    return Array.from({ length: n }, () => defaultFor(spec.items ?? {}));
  }
  return {};
}

function renderField(container, key, spec, target) {
  if (spec.type === 'object' && spec.properties?.src) {
    renderPhoto(container, key, spec, target);
    return;
  }

  if (spec.type === 'object' && spec.properties) {
    const group = document.createElement('div');
    group.className = 'group';
    group.innerHTML = `<div class="gtitle">${escapeHtml(labelOf(key, spec))}</div>`;
    target[key] = target[key] ?? {};
    renderObject(group, spec, target[key]);
    container.append(group);
    return;
  }

  if (spec.type === 'array' && spec.items?.type === 'object') {
    const group = document.createElement('div');
    group.className = 'group';
    group.innerHTML = `<div class="gtitle">${escapeHtml(labelOf(key, spec))}（${(spec.minItems ?? 1)} 层）</div>`;
    target[key] = Array.isArray(target[key]) ? target[key] : defaultFor(spec);
    target[key].forEach((item, i) => {
      const sub = document.createElement('div');
      sub.className = 'group';
      sub.innerHTML = `<div class="gtitle">第 ${i + 1} 层</div>`;
      renderObject(sub, spec.items, item);
      group.append(sub);
    });
    container.append(group);
    return;
  }

  if (spec.type === 'array' && spec.maxItems === 2 && /number|integer/.test(spec.items?.type ?? '')) {
    const field = document.createElement('div');
    field.className = 'field';
    field.innerHTML = `<label>${escapeHtml(labelOf(key, spec))}</label>`;
    const pair = document.createElement('div');
    pair.className = 'pair';
    target[key] = Array.isArray(target[key]) ? target[key] : [0, 0];
    [0, 1].forEach((i) => {
      const input = document.createElement('input');
      input.type = 'number';
      input.value = target[key][i] ?? 0;
      input.step = spec.items.type === 'integer' ? '1' : '0.1';
      input.addEventListener('input', () => { target[key][i] = Number(input.value); });
      pair.append(input);
    });
    field.append(pair);
    container.append(field);
    return;
  }

  const field = document.createElement('div');
  field.className = 'field';
  const label = document.createElement('label');
  label.textContent = labelOf(key, spec);
  field.append(label);

  if (spec.enum) {
    const select = document.createElement('select');
    for (const v of spec.enum) {
      const opt = document.createElement('option');
      opt.value = v;
      opt.textContent = v;
      select.append(opt);
    }
    select.value = target[key] ?? spec.enum[0];
    select.addEventListener('change', () => { target[key] = select.value; });
    field.append(select);
  } else if (spec.type === 'boolean') {
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = Boolean(target[key]);
    cb.addEventListener('change', () => { target[key] = cb.checked; });
    field.append(cb);
  } else if (spec.type === 'number' || spec.type === 'integer') {
    const input = document.createElement('input');
    input.type = 'number';
    input.value = target[key] ?? 0;
    if (spec.minimum !== undefined) input.min = spec.minimum;
    if (spec.maximum !== undefined) input.max = spec.maximum;
    input.step = spec.type === 'integer' ? '1' : '0.01';
    input.addEventListener('input', () => { target[key] = Number(input.value); });
    field.append(input);
  } else {
    const input = document.createElement('input');
    input.type = 'text';
    input.value = target[key] ?? '';
    if (spec.maxLength) input.maxLength = spec.maxLength;
    input.addEventListener('input', () => { target[key] = input.value; });
    field.append(input);
  }

  container.append(field);
}

function renderPhoto(container, key, spec, target) {
  target[key] = target[key] ?? defaultFor(spec);
  const field = document.createElement('div');
  field.className = 'field';
  field.innerHTML = `<label>${escapeHtml(labelOf(key, spec))}</label>`;

  const preview = document.createElement('div');
  preview.className = 'hint';
  preview.textContent = target[key].src ?? '（未选）';

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'image/*';
  input.addEventListener('change', async () => {
    const file = input.files?.[0];
    if (!file) return;
    preview.textContent = '上传中…';
    try {
      const url = `/api/template/${ws.session.id}/photo?name=${encodeURIComponent(file.name)}`;
      const res = await fetch(url, { method: 'POST', body: file });
      const saved = await res.json();
      if (saved.error) throw new Error(saved.error);
      target[key].src = saved.src;
      preview.textContent = saved.src;
      logLine(`素材已放入：${saved.file}`);
    } catch (e) {
      preview.textContent = `上传失败：${e.message}`;
    }
  });

  field.append(input, preview);
  container.append(field);
}

/* ── 步骤 ───────────────────────────────── */
function renderSteps() {
  const bar = $('#stepsBar');
  bar.innerHTML = '';
  for (const s of STEPS) {
    const btn = document.createElement('button');
    btn.className = 'step-btn' + (ws.done.has(s.key) ? ' done' : '');
    btn.textContent = s.label;
    btn.disabled = ws.busy;
    btn.addEventListener('click', () => runStep(s));
    bar.append(btn);
  }
}

async function runStep(step) {
  if (ws.busy || !ws.session) return;
  ws.busy = true;
  renderSteps();
  showProgress(0, `${step.label} 准备中`, '');
  $('#tplState').className = 'badge run';
  $('#tplState').textContent = `${step.label} 进行中…`;
  logLine(`${step.label} 开始`);

  try {
    await saveParams(false);
    const started = await api(`/api/template/${ws.session.id}/step`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ step: step.key }),
    });
    await followJob(started.jobId, step);
  } catch (e) {
    logLine(`${step.label} 出错：${e.message}`);
    showProgress(0, `${step.label} 出错`, e.message);
    $('#tplState').textContent = e.message;
  } finally {
    ws.busy = false;
    renderSteps();
    setTimeout(() => { $('#progress').hidden = true; }, 4000);
  }
}

/** 跟着一个作业走，直到结束；刷新后也能接着跟 */
async function followJob(jobId, step) {
  let seen = 0;
  let snap = await api(`/api/template/${ws.session.id}/job/${jobId}`);

  while (snap.status === 'running') {
    showProgress(
      snap.progress,
      `${snap.label} · 已用 ${fmt(snap.elapsedSec)}`,
      snap.etaSec > 1 ? `预估还剩 ${fmt(snap.etaSec)}` : '即将完成',
    );
    for (const line of snap.lines.slice(seen)) logLine(line);
    seen = snap.lines.length;
    await sleep(700);
    snap = await api(`/api/template/${ws.session.id}/job/${jobId}`);
  }

  for (const line of snap.lines.slice(seen)) logLine(line);
  const r = snap.result ?? {};
  logLine(`${step.label} ${r.ok ? '完成' : '失败'}：${r.message ?? snap.error ?? ''}`);
  if (r.detail) logLine(String(r.detail).slice(-1200));

  if (r.ok) {
    ws.done.add(step.key);
    showProgress(100, `${step.label} 完成`, `用时 ${fmt(snap.elapsedSec)}`);
  } else {
    showProgress(snap.progress, `${step.label} 失败`, '');
  }
  if (r.stills?.length) renderStills(r.stills);
  if (r.video) renderVideo(r.video);
  $('#tplState').className = `badge ${r.ok ? 'ok' : ''}`;
  $('#tplState').textContent = r.message ?? snap.error ?? '';
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmt = (s) => (s >= 60 ? `${Math.floor(s / 60)} 分 ${s % 60} 秒` : `${s} 秒`);

function showProgress(pct, label, eta) {
  $('#progress').hidden = false;
  $('#progress .bar i').style.width = `${Math.max(2, Math.min(100, pct))}%`;
  $('#progressLabel').textContent = label;
  $('#progressEta').textContent = eta ?? '';
}

async function saveParams(verbose = true) {
  if (!ws.session || !ws.draft) return;
  const r = await api(`/api/template/${ws.session.id}/params`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ params: ws.draft }),
  });
  if (verbose) {
    $('#paramsHint').textContent = r.message ?? '已保存';
    logLine('参数已保存');
  }
}

function renderStills(paths) {
  const box = $('#stills');
  if (!paths.length) { box.innerHTML = '<p class="hint">跑一遍「预览」才有画面。</p>'; return; }
  box.innerHTML = '';
  for (const p of paths) {
    const img = document.createElement('img');
    img.src = `/api/template/${ws.session.id}/asset?path=${encodeURIComponent(p)}`;
    img.alt = p;
    img.addEventListener('click', () => window.open(img.src, '_blank'));
    box.append(img);
  }
}

function renderVideo(path) {
  const box = $('#videoBox');
  box.innerHTML = `
    <video controls src="/api/template/${ws.session.id}/video?t=${Date.now()}"></video>
    <p class="hint">${escapeHtml(path)}</p>
  `;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ── 入口 ───────────────────────────────── */
$('#refreshTpl').addEventListener('click', loadList);
$('#saveParams').addEventListener('click', () => saveParams(true));

// 参数一改，后面的步骤就得重来（方案里锁了参数哈希）
$('#paramsForm').addEventListener('input', () => {
  if (!ws.session) return;
  $('#paramsHint').textContent = '参数已改，需从「编排」重跑';
  ws.done = new Set([...ws.done].filter((k) => k === 'new' || k === 'setup'));
  renderSteps();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && document.activeElement?.id === 'tplPath') {
    const v = document.activeElement.value.trim();
    if (v) open(v);
  }
});

loadList();
window.__aduWorkshop = { loadList, open };

// ai剪 自己的时间线工具：给助手的 tool schema + 本地调度
import { loadProject, saveProject } from './project.mjs';
import { applyOps, opsDoc } from './editor.mjs';

export const EDITOR_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'timeline_read',
      description: '读当前工程的时间线结构（片段 ID、起止、字幕全文）。改之前先读。',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline_apply',
      description: '对当前工程执行一批时间线操作。可用操作与参数见 timeline_read 返回的 ops。',
      parameters: {
        type: 'object',
        properties: {
          ops: {
            type: 'array',
            description: '操作列表，按顺序执行',
            items: {
              type: 'object',
              properties: {
                name: { type: 'string', enum: ['cut_head', 'delete_range', 'set_clip', 'move_clip', 'add_caption'] },
                params: { type: 'object' },
              },
              required: ['name'],
            },
          },
        },
        required: ['ops'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline_export',
      description: '导出当前工程。可一次出多个画幅（16:9 / 9:16 / 1:1 / 4:5），后台排队执行，返回批次号和查询地址。',
      parameters: {
        type: 'object',
        properties: {
          variants: {
            type: 'array',
            description: '要出的画幅列表；省略则按工程当前画幅出一版',
            items: {
              type: 'object',
              properties: {
                aspect: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:5'] },
                fit: { type: 'string', enum: ['contain', 'cover'] },
              },
            },
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'reference_analyze',
      description: '分析一个参考片（分辨率/帧率/切点/清晰带），返回简报。想看别人怎么剪时用它。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: '参考片完整路径' } },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'reference_scaffold',
      description: '按参考片生成一个可渲染的 motion 工程骨架；captions=true 时把参考片的台词（本地识别）一起写进去。',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: '参考片完整路径' },
          name: { type: 'string', description: '工程名' },
          captions: { type: 'boolean', description: '是否识别台词并入工程' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'template_list',
      description: '列出本机可用的 .motion 模板包（名字、路径、大小、是否加密）。',
      parameters: { type: 'object', properties: {} },
    },
  },
  {
    type: 'function',
    function: {
      name: 'template_open',
      description: '打开一个 .motion 模板包，读出它的参数和内容结构。',
      parameters: {
        type: 'object',
        properties: { path: { type: 'string', description: '模板包完整路径' } },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'template_params',
      description: '改模板参数（先 template_open 拿到参数名）。',
      parameters: {
        type: 'object',
        properties: {
          sessionId: { type: 'string', description: 'template_open 返回的会话 id' },
          params: { type: 'object', description: '参数名 → 新值' },
        },
        required: ['sessionId', 'params'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'album_film',
      description: '把一个文件夹里的图片做成相册视频：自动交替推拉、加转场、可选配乐，生成一个新工程。',
      parameters: {
        type: 'object',
        properties: {
          folder: { type: 'string', description: '图片文件夹完整路径' },
          secondsEach: { type: 'number', description: '每张停留秒数，默认 3' },
          musicPath: { type: 'string', description: '配乐路径（可选）' },
          title: { type: 'string', description: '标题文案（可选，盖在开头）' },
          name: { type: 'string', description: '工程名（可选）' },
        },
        required: ['folder'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'timeline_look',
      description: '按时间点渲染当前工程的一帧，返回图片路径。改完想确认效果、或不确定画面长什么样时用它。',
      parameters: {
        type: 'object',
        properties: { t: { type: 'number', description: '节目时间（秒）' } },
        required: ['t'],
      },
    },
  },
];

/** 把工程整理成人能读的一段（给助手看） */
export function projectBrief(project) {
  if (!project) return '当前没有打开的工程。';
  const lines = [`工程：${project.name}（id=${project.id}）· ${project.width}×${project.height} · ${project.duration}s`];
  for (const track of project.tracks) {
    if (!track.clips.length) continue;
    lines.push(`[${track.name}/${track.kind}]`);
    for (const c of track.clips) {
      const t = `${c.start.toFixed(2)}–${(c.start + c.duration).toFixed(2)}s`;
      const what = c.kind === 'text'
        ? `字幕「${c.text}」${c.text2 ? ` / 译文「${c.text2}」` : ''}`
        : c.kind === 'sequence'
          ? `序列「${c.label}」`
          : `${c.kind}「${c.label ?? c.src}」入点 ${(c.in ?? 0).toFixed(2)}s`;
      lines.push(`  ${c.id}  ${t}  ${what}`);
    }
  }
  return lines.join('\n');
}

/** 执行一次工具调用 */
export async function callEditorTool(name, args, { projectId }) {
  const started = Date.now();
  if (!isEditorTool(name)) {
    return { ok: false, text: `不认识工具 ${name}`, ms: Date.now() - started };
  }
  // 参考片相关工具不需要打开工程
  const needsProject = !['reference_analyze', 'reference_scaffold', 'album_film', 'template_list', 'template_open', 'template_params'].includes(name);
  const project = projectId ? loadProject(projectId) : null;
  if (needsProject && !project) {
    return { ok: false, text: '当前没有打开的工程（先在时间线页签打开一个工程）', ms: Date.now() - started };
  }

  if (name === 'timeline_read') {
    return { ok: true, text: `${projectBrief(project)}\n\n${opsDoc()}`, ms: Date.now() - started };
  }

  if (name === 'timeline_apply') {
    const ops = Array.isArray(args?.ops) ? args.ops : [];
    if (!ops.length) return { ok: false, text: '没有要执行的操作', ms: Date.now() - started };
    const { project: next, results } = await applyOps(project, ops);
    saveProject(next);
    const lines = results.map((r) => `${r.ok ? '✓' : '✗'} ${r.name}：${r.ok ? (r.message || '完成') : (r.reason || '失败')}`);
    return {
      ok: results.every((r) => r.ok !== false),
      text: `${lines.join('\n')}\n\n改后工程时长 ${next.duration}s`,
      ms: Date.now() - started,
      changed: true,
    };
  }

  if (name === 'timeline_look') {
    const t = Math.max(0, Number(args?.t) || 0);
    const { renderFrame } = await import('./preview.mjs');
    const r = await renderFrame(project, t);
    if (!r.ok) return { ok: false, text: `渲染失败：${r.error}`.slice(0, 400), ms: Date.now() - started };
    return { ok: true, text: `已渲染 ${r.t}s 的画面：${r.file}\n（这就是当前时间线的真实出片效果）`, ms: Date.now() - started };
  }

  if (name === 'timeline_export') {
    const variants = Array.isArray(args?.variants) && args.variants.length
      ? args.variants
      : [{ aspect: project.aspect ?? '16:9', fit: project.fit ?? 'contain' }];
    const { startBatchExport } = await import('./batch.mjs');
    const r = await startBatchExport(project, variants);
    if (!r.ok) return { ok: false, text: `导出失败：${r.error}`, ms: Date.now() - started };
    return {
      ok: true,
      changed: false,
      text: `已开始导出 ${r.count} 个版本（批次 ${r.batchId}）\n画幅：${variants.map((v) => v.aspect).join(' / ')}\n用 GET /api/export/batch?id=${r.batchId} 查进度和下载链接`,
      ms: Date.now() - started,
    };
  }

  if (name === 'template_list') {
    const { listPackages } = await import('./template.mjs');
    const pkgs = listPackages();
    if (!pkgs.length) {
      return { ok: true, changed: false, text: '本机没有找到 .motion 模板包（可以在模板页签里选一个包，或告诉我路径）', ms: Date.now() - started };
    }
    const lines = pkgs.slice(0, 40).map((p) => `- ${p.name}（${p.sizeMB}MB）\n  路径：${p.path}`);
    return { ok: true, changed: false, text: `找到 ${pkgs.length} 个模板包：\n${lines.join('\n')}`, ms: Date.now() - started };
  }

  if (name === 'template_open') {
    const { openPackage, publicView } = await import('./template.mjs');
    const path = String(args?.path ?? '');
    if (!path) return { ok: false, text: '缺少 path', ms: Date.now() - started };
    let view;
    try {
      view = await openPackage(path);
    } catch (e) {
      return { ok: false, text: `打不开这个模板：${e.message}`, ms: Date.now() - started };
    }
    const v = publicView(view);
    const params = (v.params ?? []).map((p) => `- ${p.name}（${p.type}）：${p.label ?? ''} 当前 ${JSON.stringify(p.value ?? p.default)}`);
    return {
      ok: true,
      changed: false,
      text: `已打开模板：${v.name ?? path}\n会话 ${v.id}\n参数 ${(v.params ?? []).length} 个：\n${params.join('\n') || '（没有可调参数）'}`,
      ms: Date.now() - started,
    };
  }

  if (name === 'template_params') {
    const { getSession, saveParams, publicView } = await import('./template.mjs');
    const session = getSession(String(args?.sessionId ?? ''));
    if (!session) return { ok: false, text: '会话不存在，先 template_open 打开模板', ms: Date.now() - started };
    saveParams(session, args?.params ?? {});
    const v = publicView(session);
    return { ok: true, changed: true, text: `参数已保存：${Object.keys(args?.params ?? {}).join('、')}\n当前参数：${JSON.stringify(v.params?.map((p) => [p.name, p.value]))}`, ms: Date.now() - started };
  }

  if (name === 'album_film') {
    const { albumFilm } = await import('./album.mjs');
    const { saveProject } = await import('./project.mjs');
    const r = await albumFilm(args ?? {});
    if (!r.ok) return { ok: false, text: `相册生成失败：${r.error}`, ms: Date.now() - started };
    const saved = saveProject(r.project);
    return { ok: true, text: `相册已生成：${saved.name}（id=${saved.id}）\n${r.summary}`, ms: Date.now() - started, changed: true };
  }

  if (name === 'reference_analyze') {
    const path = String(args?.path ?? '');
    if (!path) return { ok: false, text: '缺少 path', ms: Date.now() - started };
    const { analyze, toBrief } = await import('./reference.mjs');
    const result = await analyze(path, { at: args?.at ?? [2, 5, 8] });
    return { ok: true, text: toBrief(result).slice(0, 4000), ms: Date.now() - started };
  }

  if (name === 'reference_scaffold') {
    const path = String(args?.path ?? '');
    if (!path) return { ok: false, text: '缺少 path', ms: Date.now() - started };
    const { analyze } = await import('./reference.mjs');
    const { scaffoldProject } = await import('./scaffold.mjs');
    const { transcribe } = await import('./asr.mjs');

    const analysis = await analyze(path, {});
    let cues = [];
    if (args?.captions) {
      try {
        const t = await transcribe(path, { model: 'base', language: 'zh' });
        cues = t.cues ?? [];
      } catch {
        cues = [];
      }
    }
    const made = scaffoldProject(path, analysis, { name: args?.name, cues });
    return {
      ok: true,
      text: `工程已生成：${made.dir}\n文件：${made.files.join(' · ')}\n${cues.length ? `字幕 ${cues.length} 条（已写进页面 + assets/captions.srt）` : '未识别台词'}`,
      ms: Date.now() - started,
      changed: false,
    };
  }

  return { ok: false, text: `不认识工具 ${name}`, ms: Date.now() - started };
}

export function isEditorTool(name) {
  return ['timeline_read', 'timeline_apply', 'timeline_look', 'timeline_export', 'album_film', 'template_list', 'template_open', 'template_params', 'reference_analyze', 'reference_scaffold'].includes(name);
}

#!/usr/bin/env node
// ai剪 的 MCP 服务器（stdio）：让任何支持 MCP 的助手直接改时间线
// 用法：node mcp-server.mjs（在助手那边配成本机命令即可）
// 端口：用环境变量 AIJIAN_BASE 指定（默认 http://127.0.0.1:7717）
import { createInterface } from 'node:readline';

const BASE = (process.env.AIJIAN_BASE ?? 'http://127.0.0.1:7717').replace(/\/+$/, '');

async function postJson(path, body) {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body ?? {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

async function getJson(path) {
  const r = await fetch(`${BASE}${path}`);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? `HTTP ${r.status}`);
  return j;
}

/** 当前打开的工程；工具真需要它时才要 */
async function activeId() {
  const j = await getJson('/api/workspace');
  if (!j.activeProjectId) throw new Error('ai剪 里没有打开的工程（先在软件里打开或新建一个）');
  return j.activeProjectId;
}

const TOOLS = [
  {
    name: 'timeline_read',
    description: '读当前工程的时间线结构（片段 ID、起止、字幕全文）和可用操作说明。改之前先读。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'timeline_apply',
    description: '对当前工程执行一批时间线操作。可用操作与参数见 timeline_read 返回的 ops（剪辑/画面/转场/字幕/工程共 27 条）。',
    inputSchema: {
      type: 'object',
      properties: {
        ops: {
          type: 'array',
          description: '按顺序执行的操作，形如 [{"name":"cut_head","params":{"seconds":2}}]',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: '操作名，见 timeline_read 返回的 ops' },
              params: { type: 'object', description: '该操作的参数' },
            },
            required: ['name'],
          },
        },
      },
      required: ['ops'],
    },
  },
  {
    name: 'timeline_look',
    description: '按时间点渲一帧 PNG 出来看（确认画面长什么样时用）。',
    inputSchema: {
      type: 'object',
      properties: { t: { type: 'number', description: '节目时间（秒）' } },
      required: ['t'],
    },
  },
  {
    name: 'reference_analyze',
    description: '分析一个参考片（画布/帧率/时长/切点/清晰带），返回简报。不需要先打开工程。',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: '参考片完整路径' } },
      required: ['path'],
    },
  },
];

async function call(name, args) {
  if (name === 'reference_analyze') {
    if (!args?.path) throw new Error('缺少 path');
    const j = await postJson('/api/reference/analyze', { path: args.path });
    return j.brief ?? JSON.stringify(j.result ?? {}).slice(0, 2000);
  }

  const id = await activeId();

  if (name === 'timeline_read') {
    const j = await getJson(`/api/editor/read?id=${encodeURIComponent(id)}`);
    const { project, ops } = j;
    const lines = [`工程：${project.name}（id=${project.id}）· ${project.width}×${project.height} · ${project.duration}s`];
    for (const track of project.tracks) {
      if (!track.clips.length) continue;
      lines.push(`[${track.name}/${track.kind}]`);
      for (const c of track.clips) {
        const what = c.kind === 'text' ? `字幕「${c.text}」` : c.kind === 'sequence' ? `序列「${c.label}」` : `${c.kind}「${c.label ?? c.src}」`;
        lines.push(`  ${c.id}  ${c.start.toFixed(2)}–${(c.start + c.duration).toFixed(2)}s  ${what}`);
      }
    }
    return `${lines.join('\n')}\n\n${ops}`;
  }

  if (name === 'timeline_apply') {
    const j = await postJson('/api/editor/apply', { id, ops: args?.ops ?? [] });
    return (j.results ?? []).map((x) => `${x.ok ? '✓' : '✗'} ${x.name}：${x.ok ? (x.message || '完成') : (x.reason || '失败')}`).join('\n');
  }

  if (name === 'timeline_look') {
    const t = Number(args?.t ?? 0);
    const j = await postJson('/api/preview/frame', { id, t });
    return `已渲 ${j.t}s 那一帧：${j.file}\n浏览器看：${BASE}${j.url}`;
  }

  throw new Error(`不认识工具 ${name}`);
}

const send = (obj) => process.stdout.write(`${JSON.stringify(obj)}\n`);

const rl = createInterface({ input: process.stdin });
rl.on('line', async (line) => {
  const text = line.trim();
  if (!text) return;
  let msg;
  try { msg = JSON.parse(text); } catch { return; }
  const { id, method, params } = msg;

  try {
    if (method === 'initialize') {
      send({ jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'aijian', version: '1.0.6' } } });
      return;
    }
    if (method === 'notifications/initialized') return;

    if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'tools/call') {
      try {
        const text2 = await call(params?.name, params?.arguments ?? {});
        send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: String(text2) }] } });
      } catch (e) {
        send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `错误：${e.message}` }], isError: true } });
      }
      return;
    }

    if (id !== undefined) {
      send({ jsonrpc: '2.0', id, error: { code: -32601, message: `不支持的方法 ${method}` } });
    }
  } catch (e) {
    if (id !== undefined) send({ jsonrpc: '2.0', id, error: { code: -32603, message: e.message } });
  }
});

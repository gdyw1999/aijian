#!/usr/bin/env node
// ai剪 的 MCP 服务器（stdio）：让任何支持 MCP 的助手直接改时间线
// 用法：node mcp-server.mjs（在助手那边配成本机命令即可）
import { createInterface } from 'node:readline';

const BASE = process.env.AIJIAN_BASE ?? 'http://127.0.0.1:7717';

const TOOLS = [
  {
    name: 'timeline_read',
    description: '读当前工程的时间线结构（片段 ID、起止、字幕全文）和可用操作说明。改之前先读。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'timeline_apply',
    description: '对当前工程执行一批时间线操作。可用操作见 timeline_read 返回的 ops（cut_head / delete_range / set_clip / move_clip / add_caption）。',
    inputSchema: {
      type: 'object',
      properties: {
        ops: {
          type: 'array',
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
];

async function activeId() {
  const r = await fetch(`${BASE}/api/workspace`);
  const j = await r.json();
  if (!j.activeProjectId) throw new Error('ai剪 里没有打开的工程');
  return j.activeProjectId;
}

async function call(name, args) {
  const id = await activeId();
  if (name === 'timeline_read') {
    const r = await fetch(`${BASE}/api/editor/read?id=${encodeURIComponent(id)}`);
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? '读取失败');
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
    const r = await fetch(`${BASE}/api/editor/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify({ id, ops: args?.ops ?? [] }),
    });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error ?? '执行失败');
    return (j.results ?? []).map((x) => `${x.ok ? '✓' : '✗'} ${x.name}：${x.ok ? (x.message || '完成') : (x.reason || '失败')}`).join('\n');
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
      send({ jsonrpc: '2.0', id, result: { protocolVersion: '2024-11-05', capabilities: { tools: {} }, serverInfo: { name: 'aijian', version: '0.1.0' } } });
      return;
    }
    if (method === 'notifications/initialized') return;

    if (method === 'tools/list') {
      send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
      return;
    }

    if (method === 'tools/call') {
      const name = params?.name;
      const args = params?.arguments ?? {};
      try {
        const text = await call(name, args);
        send({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text }] } });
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

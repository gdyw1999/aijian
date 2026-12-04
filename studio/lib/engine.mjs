import * as P from './paths.mjs';
import { McpClient } from './mcp-client.mjs';

const ADUDIR_MCP = P.ADUDIR_MCP;

let client = null;
let connecting = null;
let toolsCache = null;

async function getClient() {
  if (client?.isReady) return client;
  if (connecting) return connecting;
  connecting = (async () => {
    const c = new McpClient(ADUDIR_MCP);
    await c.initialize();
    toolsCache = await c.listTools();
    client = c;
    connecting = null;
    return c;
  })();
  try {
    return await connecting;
  } catch (e) {
    connecting = null;
    throw e;
  }
}

export async function engineState() {
  try {
    const c = await getClient();
    return {
      connected: true,
      command: ADUDIR_MCP,
      toolCount: toolsCache?.length ?? 0,
      tools: (toolsCache ?? []).map((t) => t.name),
    };
  } catch (e) {
    return {
      connected: false,
      command: ADUDIR_MCP,
      error: e.message,
      hint: '阿杜 MCP 没起来。通常是阿杜桌面版没运行。',
    };
  }
}

/** MCP 工具 → OpenAI function 工具格式 */
export async function openAiTools() {
  const c = await getClient();
  toolsCache = toolsCache ?? (await c.listTools());
  return toolsCache.map((t) => ({
    type: 'function',
    function: {
      name: t.name,
      description: (t.description ?? '').slice(0, 900),
      parameters: t.inputSchema ?? { type: 'object', properties: {} },
    },
  }));
}

export async function callTool(name, args) {
  const c = await getClient();
  const started = Date.now();
  try {
    const result = await c.callTool(name, args ?? {});
    const text = (result?.content ?? [])
      .filter((p) => p.type === 'text')
      .map((p) => p.text)
      .join('\n');

    // MCP 层的 isError 只表示“调用失败”；业务错误藏在正文 JSON 里
    let ok = !result?.isError;
    try {
      const parsed = JSON.parse(text);
      if (parsed && (parsed.status === 'error' || parsed.error)) ok = false;
    } catch { /* 不是 JSON，按原样 */ }

    return {
      ok,
      ms: Date.now() - started,
      text: text || JSON.stringify(result).slice(0, 2000),
      images: (result?.content ?? []).filter((p) => p.type === 'image').length,
    };
  } catch (e) {
    return { ok: false, ms: Date.now() - started, text: `调用失败：${e.message}` };
  }
}

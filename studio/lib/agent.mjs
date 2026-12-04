import { callTool, openAiTools } from './engine.mjs';
import { chat, systemMessage } from './providers.mjs';
import { EDITOR_TOOLS, callEditorTool, isEditorTool } from './editor-tools.mjs';

const MAX_STEPS = 10;
const MAX_TOOL_RESULT = 24_000;

/**
 * 跑一轮：用户一句话 → 模型（可多轮工具调用）→ 最终回答。
 * 工具分两类：ai剪 自己的时间线工具（本地执行），以及阿杜 MCP 的工具（走引擎）。
 */
export async function runTurn({ providerId, history, projectId, maxSteps = MAX_STEPS }) {
  const adudirTools = await openAiTools().catch(() => []);
  const tools = [...EDITOR_TOOLS, ...adudirTools];
  const messages = [systemMessage(projectId), ...history];
  const trace = [];
  let changed = false;

  for (let step = 0; step < maxSteps; step += 1) {
    const reply = await chat(providerId, messages, tools);

    if (!reply.toolCalls.length) {
      messages.push({ role: 'assistant', content: reply.text });
      return { text: reply.text, trace, messages, changed };
    }

    messages.push({
      role: 'assistant',
      content: reply.text || '',
      tool_calls: reply.toolCalls.map((tc) => ({
        id: tc.id,
        type: 'function',
        function: { name: tc.name, arguments: JSON.stringify(tc.args ?? {}) },
      })),
    });

    for (const tc of reply.toolCalls) {
      const result = isEditorTool(tc.name)
        ? await callEditorTool(tc.name, tc.args ?? {}, { projectId })
        : await callTool(tc.name, tc.args);
      if (result.changed) changed = true;
      trace.push({
        name: tc.name,
        args: tc.args,
        ok: result.ok,
        ms: result.ms,
        preview: String(result.text ?? '').replace(/\s+/g, ' ').slice(0, 180),
      });
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: String(result.text ?? '').slice(0, MAX_TOOL_RESULT),
      });
    }
  }

  const note = `（已连续调用工具 ${maxSteps} 步仍未收尾，先停在这里。可以把要求说得更具体一点。）`;
  messages.push({ role: 'assistant', content: note });
  return { text: note, trace, messages, changed };
}

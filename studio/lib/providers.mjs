import { loadSettings, resolveKey } from './settings.mjs';

const SYSTEM_PROMPT = `你是「ai剪」里的剪辑助手，可以直接读写用户当前打开的时间线工程。

你自己的工具（优先用）：
- timeline_read：读工程结构（片段 ID、起止时间、字幕全文）和可用操作说明。改之前先读。
- timeline_apply：执行一批操作（cut_head / delete_range / set_clip / move_clip / add_caption 等 27 条）。
- timeline_look：按时间点渲一帧出来看。改完想确认效果、或不确定画面长什么样时用它。
- timeline_export：导出成片，可一次出多个画幅（16:9 / 9:16 / 1:1 / 4:5）。
- reference_analyze / reference_scaffold：分析参考片、按参考片生成 motion 工程（可带台词）。

如果还接了阿杜剪辑台的 MCP 工具（adudir_*），只在用户明确要求操作阿杜那边时使用。

规则：
- 先 timeline_read 再改；片段 ID 只用读回来的，不要编。
- 一次改完再回复，别反复试探。
- 操作失败照原文转述原因，不要假装成功。
- 用中文回答，简洁。`;

export function systemMessage() {
  return { role: 'system', content: SYSTEM_PROMPT };
}

/**
 * 这个供应商大概能不能看图（参考片「看画面」那一层要用）。
 * 显式写了 vision:true/false 就照它；没写按模型名猜，猜不出来就当能试（失败会退回纯文本方案）。
 */
export function looksVisionCapable(provider) {
  if (!provider) return false;
  if (provider.vision === true) return true;
  if (provider.vision === false) return false;
  if (String(provider.kind ?? '').toLowerCase() === 'mock') return false;
  const name = `${provider.model ?? ''} ${provider.label ?? ''}`.toLowerCase();
  if (/(vl|vision|kimi|gpt-4o|gpt-4\.1|gpt-5|claude-3|claude-4|gemini|glm-4v|internvl|llava|doubao-1\.5-vision|qwen2?\.5?-vl)/i.test(name)) return true;
  // 名字看不出来的：anthropic 协议默认不发图（很多兼容端点并不支持），openai 兼容的交给模型自己报错
  return String(provider.kind ?? 'openai').toLowerCase() !== 'anthropic';
}

/** 供应商地址归一化：去掉结尾斜杠和误贴进来的具体路径 */
function baseFor(provider) {
  return String(provider.baseURL ?? '')
    .trim()
    .replace(/\/(chat\/completions|v1\/messages|messages)\/?$/i, '')
    .replace(/\/+$/, '');
}

/**
 * 实际走哪套协议：
 * - anthropic：DeepSeek 的 /anthropic、Claude 官方等，走 POST {base}/v1/messages
 * - 其余（openai / gemini）：OpenAI Chat Completions 兼容端点；Gemini 自动补 /openai
 */
function protocolOf(provider) {
  const kind = String(provider.kind ?? 'openai').toLowerCase();
  if (kind === 'anthropic') return 'anthropic';
  return 'openai';
}

function openaiBase(provider) {
  let base = baseFor(provider);
  if (String(provider.kind ?? '').toLowerCase() === 'gemini' && !/\/openai$/i.test(base)) {
    base = `${base.replace(/\/v1beta$|\/v1$/i, '')}/v1beta/openai`;
  }
  return base;
}

export async function chat(providerId, messages, tools, options = {}) {
  const settings = loadSettings();
  const provider = settings.providers.find((p) => p.id === providerId);
  if (!provider) throw new Error(`未知助手：${providerId}`);

  if ((provider.kind ?? 'openai') === 'mock') return mockChat(messages, tools);

  const key = resolveKey(provider);
  if (!key) throw new Error(`${provider.label} 还没配置钥匙`);

  if (protocolOf(provider) === 'anthropic') return anthropicChat(provider, key, messages, tools, options);
  return openaiChat(provider, key, messages, tools, options);
}

async function openaiChat(provider, key, messages, tools, options = {}) {
  // 有的模型（如 kimi-k3.1-pro）只接受 temperature=1，被拒时自动降级重试一次
  const temperature = Number.isFinite(provider.temperature) ? Number(provider.temperature) : 0.3;
  const body = {
    model: provider.model,
    messages,
    temperature,
    max_tokens: Number(options.maxTokens) > 0 ? Number(options.maxTokens) : 4096,
  };
  if (tools?.length) {
    body.tools = tools;
    body.tool_choice = 'auto';
  }

  const send = () => fetch(`${openaiBase(provider)}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
  });

  let res = await send();
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    if (res.status === 400 && /temperature/i.test(text) && body.temperature !== 1) {
      body.temperature = 1;
      const retry = await send();
      if (retry.ok) {
        const data = await retry.json();
        const message = data.choices?.[0]?.message ?? {};
        return {
          text: message.content ?? '',
          toolCalls: (message.tool_calls ?? []).map((c) => ({
            id: c.id,
            name: c.function?.name,
            args: safeParse(c.function?.arguments),
          })),
          rawMessage: message,
        };
      }
      const retryText = await retry.text().catch(() => '');
      throw new Error(`${provider.label} 返回 ${retry.status}: ${retryText.slice(0, 300)}`);
    }
    throw new Error(`${provider.label} 返回 ${res.status}: ${text.slice(0, 300)}`);
  }
  const data = await res.json();
  const message = data.choices?.[0]?.message ?? {};
  return {
    text: message.content ?? '',
    toolCalls: (message.tool_calls ?? []).map((c) => ({
      id: c.id,
      name: c.function?.name,
      args: safeParse(c.function?.arguments),
    })),
    rawMessage: message,
  };
}

/** Anthropic Messages：请求/回包格式跟 OpenAI 完全不一样，这里做双向翻译 */
async function anthropicChat(provider, key, messages, tools, options = {}) {
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => String(m.content ?? ''))
    .join('\n\n');

  const body = {
    model: provider.model,
    max_tokens: Number(options.maxTokens) > 0 ? Number(options.maxTokens) : (Number(provider.maxTokens) > 0 ? Number(provider.maxTokens) : 4096),
    temperature: 0.3,
    messages: toAnthropicMessages(messages),
  };
  if (system) body.system = system;
  if (tools?.length) {
    body.tools = tools.map((t) => ({
      name: t.function?.name ?? t.name,
      description: t.function?.description ?? t.description ?? '',
      input_schema: t.function?.parameters ?? t.input_schema ?? { type: 'object', properties: {} },
    }));
    body.tool_choice = { type: 'auto' };
  }

  const res = await fetch(`${baseFor(provider)}/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': key,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`${provider.label} 返回 ${res.status}: ${text.slice(0, 300)}`);
  }
  const data = await res.json();
  const blocks = Array.isArray(data.content) ? data.content : [];
  return {
    text: blocks.filter((b) => b.type === 'text').map((b) => b.text).join(''),
    toolCalls: blocks
      .filter((b) => b.type === 'tool_use')
      .map((b) => ({ id: b.id, name: b.name, args: b.input ?? {} })),
    rawMessage: { role: 'assistant', content: blocks },
  };
}

/** OpenAI 形状的历史 → Anthropic 形状；连续的工具结果要合进同一条 user 消息 */
function toAnthropicMessages(messages) {
  const out = [];
  for (const m of messages) {
    if (!m || m.role === 'system') continue;
    if (m.role === 'user') {
      out.push({ role: 'user', content: toAnthropicUserContent(m.content) });
      continue;
    }
    if (m.role === 'assistant') {
      const content = [];
      if (m.content) content.push({ type: 'text', text: String(m.content) });
      for (const tc of m.tool_calls ?? []) {
        content.push({
          type: 'tool_use',
          id: tc.id,
          name: tc.function?.name ?? tc.name,
          input: tc.function?.arguments
            ? safeParse(tc.function.arguments)
            : (tc.args ?? {}),
        });
      }
      out.push({ role: 'assistant', content: content.length ? content : '' });
      continue;
    }
    if (m.role === 'tool') {
      const block = {
        type: 'tool_result',
        tool_use_id: m.tool_call_id,
        content: String(m.content ?? ''),
      };
      const prev = out[out.length - 1];
      if (prev && prev.role === 'user' && Array.isArray(prev.content)) prev.content.push(block);
      else out.push({ role: 'user', content: [block] });
    }
  }
  return out;
}

/**
 * OpenAI 形状的 user content → Anthropic 形状。
 * 带图的请求（参考片看画面）会传数组 content；以前直接 String() 会变成 "[object Object]"，
 * 模型那边只会回一句看不懂的报错。这里把 data:image/...;base64 转成 Anthropic 的 image 块。
 */
function toAnthropicUserContent(content) {
  if (!Array.isArray(content)) return String(content ?? '');
  const blocks = [];
  for (const part of content) {
    if (!part) continue;
    if (part.type === 'text') {
      blocks.push({ type: 'text', text: String(part.text ?? '') });
    } else if (part.type === 'image_url') {
      const url = String(part.image_url?.url ?? '');
      const m = url.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
      if (m) blocks.push({ type: 'image', source: { type: 'base64', media_type: m[1], data: m[2] } });
      else if (url) blocks.push({ type: 'text', text: `（图片：${url}）` });
    }
  }
  return blocks.length ? blocks : '';
}

function safeParse(text) {
  if (!text) return {};
  try { return JSON.parse(text); } catch { return { _raw: text }; }
}

/**
 * 演练模式：不联网、不花钱，但真的会读写时间线。
 * 它只认几句固定说法，用来验证「对话 → 操作 → 时间线」这条链路。
 */
async function mockChat(messages, tools) {
  const lastUser = [...messages].reverse().find((m) => m.role === 'user');
  const text = String(lastUser?.content ?? '');
  const toolMsgs = messages.filter((m) => m.role === 'tool');
  const lastTool = toolMsgs[toolMsgs.length - 1];

  // 还没读过 → 先看有没有"参考片"或"导出"这类不需要读工程的活
  if (!lastTool) {
    // 只要句子里出现参考片 + 一个盘符路径，就认为是在说参考片
    const refPath = /参考片|参考视频|这个片|这段片/.test(text) ? text.match(/([A-Za-z]:[\\/][^\n]+)/) : null;
    if (refPath) {
      const [path] = [refPath[1].trim()];
      const scaffold = /生成|骨架|工程/.test(text);
      return {
        text: '',
        toolCalls: [{
          id: scaffold ? 'mock-ref-scaffold' : 'mock-ref',
          name: scaffold ? 'reference_scaffold' : 'reference_analyze',
          args: scaffold ? { path, captions: /字幕|台词/.test(text) } : { path },
        }],
        rawMessage: null,
      };
    }
    if (/导出|出片|多版本/.test(text)) {
      const variants = /横.*竖|两版|多版本/.test(text)
        ? [{ aspect: '16:9' }, { aspect: '9:16' }]
        : [{ aspect: '9:16', fit: 'cover' }];
      return { text: '', toolCalls: [{ id: 'mock-export', name: 'timeline_export', args: { variants } }], rawMessage: null };
    }
    return { text: '', toolCalls: [{ id: 'mock-read', name: 'timeline_read', args: {} }], rawMessage: null };
  }

  // 刚读完 → 解析指令
  if (lastTool.tool_call_id === 'mock-read') {
    // 想看画面：直接渲一帧
    const look = String(text).match(/(?:看|瞧|渲染).*?(\d+(?:\.\d+)?)\s*秒|(\d+(?:\.\d+)?)\s*秒.*?(?:画面|效果|看)/);
    if (look) {
      const t = Number(look[1] ?? look[2] ?? 0);
      return { text: '', toolCalls: [{ id: 'mock-look', name: 'timeline_look', args: { t } }], rawMessage: null };
    }

    const ops = parseCommand(text, String(lastTool.content ?? ''));
    if (!ops.length) {
      return {
        text: '（演练模式）我能听懂这些说法：\n· 剪掉开头 2 秒\n· 删掉 3 到 5 秒\n· 加一条字幕：你好世界\n· 加个转场 0.8 秒\n· 调亮 / 调暗\n· 加速到 1.5 倍\n· 在 3 秒处打个标记\n\n接上真实模型后，这里就是它自己的判断。',
        toolCalls: [],
        rawMessage: null,
      };
    }
    return { text: '', toolCalls: [{ id: 'mock-apply', name: 'timeline_apply', args: { ops } }], rawMessage: null };
  }

  // 刚导出了 → 汇报批次
  if (lastTool.tool_call_id === 'mock-export') {
    return { text: `（演练模式）${String(lastTool.content ?? '').split('\n').slice(0, 3).join('\n')}`, toolCalls: [], rawMessage: null };
  }

  // 刚跑了参考片 → 汇报
  if (lastTool.tool_call_id === 'mock-ref' || lastTool.tool_call_id === 'mock-ref-scaffold') {
    return { text: `（演练模式）${String(lastTool.content ?? '').split('\n').slice(0, 4).join('\n')}`, toolCalls: [], rawMessage: null };
  }

  // 刚渲了帧 → 告诉用户图在哪
  if (lastTool.tool_call_id === 'mock-look') {
    return {
      text: `（演练模式）渲好了：\n\n${String(lastTool.content ?? '').split('\n')[0]}`,
      toolCalls: [],
      rawMessage: null,
    };
  }

  // 刚改完 → 汇报
  return {
    text: `（演练模式）已经照你说的改完了：\n\n${String(lastTool.content ?? '').split('\n').slice(0, 6).join('\n')}\n\n切到「时间线」页签就能看到结果，Ctrl+Z 可以撤销。`,
    toolCalls: [],
    rawMessage: null,
  };
}

/** 只认几种固定说法，够验证链路 */
function parseCommand(text, brief = '') {
  const firstVideo = (String(brief).match(/^\s+([\w-]+)\s+[\d.]+–.*(?:video|序列)/m) ?? [])[1];
  const ops = [];
  const cut = text.match(/剪掉开头\s*(\d+(?:\.\d+)?)\s*秒/);
  if (cut) ops.push({ name: 'cut_head', params: { seconds: Number(cut[1]) } });

  const del = text.match(/删(?:掉)?\s*(\d+(?:\.\d+)?)\s*(?:到|至|-|~)\s*(\d+(?:\.\d+)?)\s*秒/);
  if (del) ops.push({ name: 'delete_range', params: { start: Number(del[1]), end: Number(del[2]) } });

  const cap = text.match(/加(?:一条)?字幕[:：]\s*(.+)/);
  if (cap) ops.push({ name: 'add_caption', params: { text: cap[1].trim(), start: 0, duration: 2.5 } });

  const trans = text.match(/加(?:个)?转场\s*(\d+(?:\.\d+)?)?\s*秒?/);
  if (trans && firstVideo) ops.push({ name: 'set_transition', params: { clipId: firstVideo, type: 'zoom', duration: Number(trans[1] || 0.6) } });

  if (firstVideo && /调亮|提亮/.test(text)) ops.push({ name: 'set_color', params: { clipId: firstVideo, brightness: 1.2 } });
  if (firstVideo && /调暗|压暗/.test(text)) ops.push({ name: 'set_color', params: { clipId: firstVideo, brightness: 0.8 } });

  const speed = text.match(/加速到\s*(\d+(?:\.\d+)?)\s*倍/);
  if (speed && firstVideo) ops.push({ name: 'set_speed', params: { clipId: firstVideo, speed: Number(speed[1]) } });

  const mark = text.match(/在?\s*(\d+(?:\.\d+)?)\s*秒(?:处|的地方)?(?:打|加|做)(?:个)?标记/);
  if (mark) ops.push({ name: 'add_marker', params: { t: Number(mark[1]), label: '助手标记' } });

  return ops;
}

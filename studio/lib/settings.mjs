import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const SETTINGS_PATH = join(HERE, 'settings.json');

const DEFAULTS = {
  defaultProvider: 'mock',
  providers: [
    {
      id: 'mock',
      label: '演练模式（不调用模型）',
      kind: 'mock',
      note: '只用本地规则跑一遍工具链，验证接线。',
    },
  ],
};

export function loadSettings() {
  if (!existsSync(SETTINGS_PATH)) {
    writeFileSync(SETTINGS_PATH, JSON.stringify(DEFAULTS, null, 2), 'utf8');
    return structuredClone(DEFAULTS);
  }
  try {
    const raw = JSON.parse(readFileSync(SETTINGS_PATH, 'utf8'));
    return { ...structuredClone(DEFAULTS), ...raw };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function saveSettings(patch = {}) {
  const current = loadSettings();
  const next = { ...current, ...patch };
  writeFileSync(SETTINGS_PATH, JSON.stringify(next, null, 2), 'utf8');
  return next;
}

/** 钥匙优先级：显式写进设置 > 环境变量 */
export function resolveKey(provider) {
  if (provider.apiKey) return provider.apiKey;
  if (provider.apiKeyEnv && process.env[provider.apiKeyEnv]) return process.env[provider.apiKeyEnv];
  return '';
}

export function describeProviders() {
  const s = loadSettings();
  return s.providers.map((p) => ({
    id: p.id,
    label: p.label,
    kind: p.kind ?? 'openai',
    model: p.model ?? null,
    baseURL: p.baseURL ?? null,
    hasKey: p.kind === 'mock' ? true : Boolean(resolveKey(p)),
    note: p.note ?? null,
  }));
}

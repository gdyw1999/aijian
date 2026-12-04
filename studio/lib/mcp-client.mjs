// 最小 stdio MCP 客户端：换行分隔的 JSON-RPC 2.0
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';

export class McpClient {
  #proc;
  #rl;
  #seq = 0;
  #pending = new Map();
  #ready = false;
  stderr = '';

  constructor(command, args = [], options = {}) {
    this.#proc = spawn(command, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: process.platform === 'win32',
      env: { ...process.env, ...(options.env ?? {}) },
      cwd: options.cwd,
    });
    this.#proc.stderr.on('data', (d) => { this.stderr += d.toString(); });
    this.#proc.on('exit', (code) => {
      for (const [, p] of this.#pending) p.reject(new Error(`mcp exited (${code}): ${this.stderr.slice(-500)}`));
      this.#pending.clear();
      this.#ready = false;
    });
    this.#rl = createInterface({ input: this.#proc.stdout });
    this.#rl.on('line', (line) => this.#onLine(line));
  }

  #onLine(line) {
    const text = line.trim();
    if (!text) return;
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (msg.id !== undefined && this.#pending.has(msg.id)) {
      const p = this.#pending.get(msg.id);
      this.#pending.delete(msg.id);
      if (msg.error) p.reject(Object.assign(new Error(msg.error.message ?? 'mcp error'), { data: msg.error }));
      else p.resolve(msg.result);
    }
  }

  #send(method, params) {
    const id = ++this.#seq;
    const payload = JSON.stringify({ jsonrpc: '2.0', id, method, params });
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new Error(`mcp timeout: ${method}`));
      }, 300_000);
      this.#pending.set(id, {
        resolve: (v) => { clearTimeout(timer); resolve(v); },
        reject: (e) => { clearTimeout(timer); reject(e); },
      });
      this.#proc.stdin.write(payload + '\n');
    });
  }

  async initialize() {
    const result = await this.#send('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'adu-studio', version: '0.1.0' },
    });
    this.#proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    this.#ready = true;
    return result;
  }

  async listTools() {
    const result = await this.#send('tools/list', {});
    return result?.tools ?? [];
  }

  async callTool(name, args = {}) {
    const result = await this.#send('tools/call', { name, arguments: args });
    return result;
  }

  get isReady() { return this.#ready; }

  close() {
    try { this.#rl.close(); } catch { /* ignore */ }
    try { this.#proc.stdin.end(); } catch { /* ignore */ }
    try { this.#proc.kill(); } catch { /* ignore */ }
  }
}

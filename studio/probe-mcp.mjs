import { McpClient } from './lib/mcp-client.mjs';

const CMD = 'C:\\Users\\QL0423\\AppData\\Local\\ADuDir\\assistant-gateway\\bin\\adudir-mcp.cmd';

const client = new McpClient(CMD);
try {
  const init = await client.initialize();
  console.log('initialize:', JSON.stringify(init).slice(0, 300));
  const tools = await client.listTools();
  console.log('tools:', tools.length);
  for (const t of tools) console.log(' -', t.name, '|', (t.description ?? '').slice(0, 60));
} catch (e) {
  console.error('FAILED:', e.message);
  console.error('stderr:', client.stderr.slice(-1500));
} finally {
  client.close();
}

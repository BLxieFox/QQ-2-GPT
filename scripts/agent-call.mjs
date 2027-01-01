// Local fallback for clients that load newly registered MCP tools only after restart.
// The HTTP adapter uses the same tool registry and policy as MCP. Never echo credentials.
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

const allowed = new Set(['assistant_action', 'get_agent_context', 'whoami', 'agent_wait', 'send_text', 'owner_send', 'view_image']);
async function call() {
  const name = process.argv[2];
  if (!allowed.has(name)) throw new Error('Unsupported tool');
  if (!process.env.MCP_AUTH_TOKEN) loadEnvFile(process.env.QQ2GPT_ENV_FILE || fileURLToPath(new URL('../.env', import.meta.url)));
  const port = Number(process.env.PORT || 8000);
  if (!process.env.MCP_AUTH_TOKEN || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Missing local configuration');
  let json = '';
  for await (const part of process.stdin.setEncoding('utf8')) json += part;
  const args = JSON.parse(json.replace(/^\uFEFF/, '').trim() || '{}');
  const res = await fetch('http://127.0.0.1:' + port + '/api/call', {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(45000),
    headers: { authorization: 'Bearer ' + process.env.MCP_AUTH_TOKEN, 'content-type': 'application/json' },
    body: JSON.stringify({ name, arguments: args })
  });
  const reply = await res.json();
  if (!res.ok || !reply.ok) {
    console.error('Tool unavailable or rejected: ' + name + ' HTTP ' + res.status);
    process.exitCode = 1;
    return;
  }
  console.log(JSON.stringify(reply.result ?? reply.image));
}
call().catch(() => { console.error('Check local service, tool name, configuration and JSON input.'); process.exitCode = 1; });

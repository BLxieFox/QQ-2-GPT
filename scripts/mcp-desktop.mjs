// Keep cursors and pending actions in the running desktop service.
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

async function main() {
  const file = new URL('../../../../profile/.env', import.meta.url);
  const { PORT, MCP_AUTH_TOKEN } = parseEnv(readFileSync(file, 'utf8'));
  if (!/^\d+$/.test(PORT) || !MCP_AUTH_TOKEN) throw Error();
  const local = new StdioServerTransport();
  const remote = new StreamableHTTPClientTransport(new URL('http://127.0.0.1:' + PORT + '/mcp'), {
    requestInit: { redirect: 'error', headers: { Authorization: 'Bearer ' + MCP_AUTH_TOKEN } },
  });
  local.onmessage = message => {
    remote.send(message).catch(() => {
      if ('id' in message && message.id != null) {
        void local.send({jsonrpc:'2.0',id:message.id,error:{code:-32000,message:'Restart QQ-2-GPT and reconnect MCP.'}});
      }
    });
  };
  remote.onmessage = message => { void local.send(message); };
  process.stdin.once('end', async () => {
    try { if (remote.sessionId) await remote.terminateSession(); } catch {}
    await remote.close();
    process.exit(0);
  });
  await remote.start();
  await local.start();
}
main().catch(() => { console.error('Start QQ-2-GPT before connecting MCP.'); process.exit(1); });

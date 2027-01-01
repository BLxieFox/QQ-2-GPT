// Single foreground process. No global Node path, shell-specific commands or stored PID files.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { fileURLToPath } from 'node:url';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const action = process.argv[2];
const file = process.env.QQ2GPT_ENV_FILE || '.env';
if (!['setup', 'panel', 'start'].includes(action)) throw new Error('Use setup, panel or start');
if (!existsSync(file)) {
  if (action === 'panel') throw new Error('Run npm run setup first.');
  const template = readFileSync('.env.example', 'utf8');
  const config = template.replace(/^MCP_AUTH_TOKEN=.*$/m, 'MCP_AUTH_TOKEN=' + randomBytes(32).toString('hex'));
  writeFileSync(file, config, { flag: 'wx', mode: 0o600 });
  console.log('Created private .env. Set ONEBOT_WS_URL and ONEBOT_ACCESS_TOKEN for your own OneBot runtime.');
} else if (action === 'setup') {
  console.log('Keeping existing .env unchanged.');
}
if (action === 'setup') process.exit(0);
loadEnvFile(file);
const port = Number(process.env.PORT || 8000);
const token = process.env.MCP_AUTH_TOKEN?.trim();
if (!token || token.length < 24) throw new Error('Set a unique MCP_AUTH_TOKEN (24+ random characters) in .env.');
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PORT');
const base = 'http://127.0.0.1:' + port;
if (action === 'panel') {
  console.log('Private administrator link. Do not share or capture this URL.');
  console.log(base + '/login/' + encodeURIComponent(token) + '/');
} else {
  process.env.HOST = '127.0.0.1';
  process.env.QQ2GPT_URL = base;
  const { cli } = await import('../dist/index.js');
  await cli(['serve']);
  if (process.env.QQ2GPT_DESKTOP === '1') console.log('READY ' + JSON.stringify({token, port}));
  else console.log('Run npm run panel in another terminal for the private WebUI link. Ctrl+C stops this process.');
  const { main } = await import('../examples/ai-bridge.mjs');
  await main();
}

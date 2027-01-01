// Private pipe to the Flutter parent. Never put credentials in process arguments.
import { createInterface } from 'node:readline';
import { readFileSync, existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { parseEnv } from 'node:util';
import { envFilePath, updateEnvFile } from '../dist/env-file.js';

const input = createInterface({ input: process.stdin });
input.on('close', () => process.exit(0));
const file = envFilePath();
if (!existsSync(file)) {
  const template = parseEnv(readFileSync('.env.example','utf8'));
  updateEnvFile(file, { ...template, MCP_AUTH_TOKEN: randomBytes(32).toString('hex') });
}
const request = JSON.parse((await input[Symbol.asyncIterator]().next()).value);
if (request.url !== undefined) {
  const url = new URL(request.url);
  if (!['ws:', 'wss:'].includes(url.protocol) || url.username || url.password ||
      !Number.isInteger(request.port) || request.port < 1 || request.port > 65535) throw Error('Invalid endpoint');
  const updates = { ONEBOT_WS_URL: url.href, PORT: String(request.port) };
  if (request.clear) updates.ONEBOT_ACCESS_TOKEN = '';
  else if (request.secret) {
    if (!/^[a-zA-Z0-9_.:@%+,-]+$/.test(request.secret)) throw Error('Invalid token format');
    updates.ONEBOT_ACCESS_TOKEN = request.secret;
  }
  updateEnvFile(file, updates);
}
const env = parseEnv(readFileSync(file,'utf8'));
const details = { url: env.ONEBOT_WS_URL, port: Number(env.PORT), configured: !!env.ONEBOT_ACCESS_TOKEN };
console.log('CONFIG ' + JSON.stringify(details));
process.env.QQ2GPT_DESKTOP = '1';
process.argv[2] = 'start';
await import('./local.mjs');

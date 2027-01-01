import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { envFilePath } from './env-file.js';

// HTTP, stdio and the local bridge share one expiring marker beside the selected .env.
// The marker contains a random session identifier only, no messages or credentials.
export const ttl = 75;
const marker = () => envFilePath() + '.agent-lease';

export function currentListener(): string | undefined {
  try {
    const file = marker();
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > 64 || Date.now() - stat.mtimeMs >= ttl * 1000) return;
    return fs.readFileSync(file, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
}

export function beginListener() {
  const id = randomUUID();
  const file = marker();
  if (currentListener()) throw new Error('已有 Agent 在监听，请先停止原监听或等待接管过期。');
  try {
    if (Date.now() - fs.lstatSync(file).mtimeMs >= ttl * 1000) fs.unlinkSync(file);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  fs.writeFileSync(file, id, { flag: 'wx', mode: 0o600 });
  return id;
}

export function renewListener(id: string, stop = false) {
  if (!id || currentListener() !== id) throw new Error('监听已过期或更换，请重新初始化游标。');
  if (stop) fs.unlinkSync(marker());
  else {
    const now = new Date();
    fs.utimesSync(marker(), now, now);
  }
}

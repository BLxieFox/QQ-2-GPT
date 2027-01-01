/* Read/update the project's .env file without clobbering comments or unrelated keys (used by the WebUI). */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The qq2gpt project directory (dist/env-file.js → ..). */
export const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** .env edited by the WebUI; QQ2GPT_ENV_FILE overrides (tests / custom installs). */
export function envFilePath(): string {
  return process.env.QQ2GPT_ENV_FILE ? path.resolve(process.env.QQ2GPT_ENV_FILE) : path.join(projectRoot, '.env');
}

/** Path of the Codex config.toml (CODEX_CONFIG wins, then CODEX_HOME, then ~/.codex/config.toml). */
export function codexConfigPath(): string {
  if (process.env.CODEX_CONFIG) return path.resolve(process.env.CODEX_CONFIG);
  const home = process.env.CODEX_HOME || path.join(process.env.USERPROFILE || process.env.HOME || '.', '.codex');
  return path.join(home, 'config.toml');
}

const KEY_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Unquoted when safe, otherwise a double-quoted string which node --env-file understands. */
function formatValue(v: string): string {
  if (/^[A-Za-z0-9_./:@%+,-]*$/.test(v)) return v;
  return JSON.stringify(v);
}

/**
 * Update KEY=VALUE lines in an env file, appending missing keys. Commented-out lines are left alone.
 * The file is written atomically (tmp + rename).
 */
export function updateEnvFile(file: string, updates: Record<string, string>): void {
  const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const lines = current.split(/\r?\n/);
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  if (lines.length === 1 && lines[0] === '') lines.pop();

  const seen = new Set<string>();
  const out = lines.map((line) => {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(line);
    if (!m) return line;
    const key = m[1];
    if (!Object.prototype.hasOwnProperty.call(updates, key) || seen.has(key)) return line;
    seen.add(key);
    return `${key}=${formatValue(updates[key])}`;
  });
  for (const [key, value] of Object.entries(updates)) {
    if (!KEY_RE.test(key)) throw new Error(`invalid env key: ${key}`);
    if (!seen.has(key)) out.push(`${key}=${formatValue(value)}`);
    seen.add(key);
  }

  const content = `${out.join('\n')}\n`;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, content, { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  fs.renameSync(tmp, file);
}

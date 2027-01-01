import fs from 'node:fs';
import path from 'node:path';
import { parseEnv } from 'node:util';
import { applyPolicy, eventAllowed } from './access.js';
import { envFilePath } from './env-file.js';
import { onebot } from './onebot.js';

let file: string | undefined;
let previous: string | undefined;
const fields = [
  'QQ_BEHAVIOR_BLOCKS',
  'AI_DESKTOP', 'AI_POKE_SEND', 'AI_ZONE_READ', 'AI_ZONE_POST', 'AI_ZONE_VISIBILITY',
  'AI_PERSONA_B64', 'AI_SYSTEM_PROMPT', 'AI_COMMANDS', 'AI_ENABLED', 'AI_OWNER_AGENT',
  'AI_POKE', 'AI_GROUP_MODE', 'AI_KEYWORDS', 'AI_MENTION_SENDER', 'AI_SEND_IMAGES',
  'AI_DRAW', 'AI_VISION', 'AI_THINK', 'AI_TIMEOUT_MS', 'AI_SPLIT_SIZE', 'AI_SPLIT_DELAY_MS',
  'AI_PROVIDER', 'AI_MODEL', 'AI_IMAGE_MODEL',
];
const policyKeys = ['QQ_OWNER_QQ', 'QQ_USER_WHITELIST', 'QQ_GROUP_WHITELIST'];
const pinned = new Map<string, string>();

export function startStdioSync() {
  // Only follow the file explicitly loaded by this client. Never adopt an unrelated .env.
  const arg = process.execArgv.find(v => /^--env-file(?:-if-exists)?=/.test(v));
  if (!arg && !process.env.QQ2GPT_ENV_FILE) return;
  file = process.env.QQ2GPT_ENV_FILE ? envFilePath() : path.resolve(arg!.slice(arg!.indexOf('=') + 1));
  if (!fs.existsSync(file)) { file = undefined; return; }
  const parsed = parseEnv(fs.readFileSync(file, 'utf8'));
  for (const k of [...fields, ...policyKeys]) {
    const initial = process.env[k];
    if (initial !== undefined && initial !== parsed[k]) pinned.set(k, initial);
  }
  syncStdioSettings();
}

export function syncStdioSettings() {
  if (!file) return;
  try {
    const raw = fs.readFileSync(file, 'utf8');
    if (raw === previous) return;
    const env = parseEnv(raw);
    const value = (k: string) => pinned.get(k) ?? env[k];
    applyPolicy({
      ownerQQ: value('QQ_OWNER_QQ') ?? '',
      userWhitelist: value('QQ_USER_WHITELIST') ?? '',
      groupWhitelist: value('QQ_GROUP_WHITELIST') ?? '',
    });
    for (const key of fields) {
      const v = value(key);
      if (v === undefined) delete process.env[key];
      else process.env[key] = v;
    }
    const events = onebot.events;
    for (let i = events.length - 1; i >= 0; i--) {
      if (!eventAllowed(events[i])) events.splice(i, 1);
    }
    previous = raw;
  } catch {
    throw new Error('Cannot refresh QQ settings. Check the configured environment file and whitelist.');
  }
}

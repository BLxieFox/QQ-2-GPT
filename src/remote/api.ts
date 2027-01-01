/* Plain JSON HTTP API for AI clients that do not speak MCP (OpenAI function calling, curl, n8n…). */
import { clearProposals } from '../tools/assistant-actions.js';
import { currentListener } from '../agent-live.js';
import { randomBytes } from 'node:crypto';
import { personaFrom } from '../commands.js';
import { replySettings } from '../agent-settings.js';
import fs from 'node:fs';
import path from 'node:path';
import type http from 'node:http';
import { onebot } from '../onebot.js';
import { compactMessage } from '../format.js';
import { resolveTarget } from '../contacts.js';
import { applyPolicy, isGroupAllowed, isUserAllowed, policySummary } from '../access.js';
import { VERSION } from '../config.js';
import { codexConfigPath, envFilePath, projectRoot, updateEnvFile } from '../env-file.js';
import { behaviors, allowed } from '../behaviors.js';
import { permitted, enabled, getTool, tools } from '../tools/registry.js';

const MAX_BODY = 64 * 1024 * 1024;

async function readJson(req: http.IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const c of req) {
    const b = c as Buffer;
    size += b.length;
    if (size > MAX_BODY) throw new Error('body too large');
    chunks.push(b);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text.trim() ? JSON.parse(text) : undefined;
}

function json(res: http.ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

const isMsg = (e: any) => e.post_type === 'message' || e.post_type === 'message_sent';
const chatKeyOf = (e: any) => (e.group_id ? `group:${e.group_id}` : `qq:${e.message_type === 'private' && (e.post_type === 'message_sent' || e.user_id === e.self_id) && e.target_id ? e.target_id : e.user_id}`);

async function runTool(name: string, args: any): Promise<any> {
  const t = getTool(name);
  if (!t || !enabled(t)) throw new Error(`tool ${name} is not available`);
  return t.handler(args);
}

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function aiSettings() {
  const provider = (process.env.AI_PROVIDER || 'ollama').toLowerCase();
  const key = process.env.OPENAI_API_KEY || '';
  const hint = key ? (key.length <= 8 ? '****' : `${key.slice(0, 3)}…${key.slice(-4)}`) : '';
  return {
    provider,
    openai_base_url: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
    ollama_url: process.env.OLLAMA_URL || 'http://127.0.0.1:11434',
    model: process.env.AI_MODEL || '',
    api_key_set: !!key,
    api_key_hint: hint,
    ...replySettings(process.env),
    persona: personaFrom(process.env),
  };
}

/** Base URL a client on this machine would use to reach us (derived from the request's Host). */
function requestBase(req: http.IncomingMessage): string {
  const host = String(req.headers.host || '').trim();
  if (host) return `http://${host}`;
  const h = process.env.HOST && !['0.0.0.0', '::', ''].includes(process.env.HOST) ? process.env.HOST : '127.0.0.1';
  return `http://${h.includes(':') ? `[${h}]` : h}:${Number(process.env.PORT || 8000)}`;
}

const tomlString = (s: string) => JSON.stringify(s);
const toPosix = (p: string) => p.replace(/\\/g, '/');

function codexSnippets(token: string, base: string) {
  const httpSnippet = [
    '# ---- qq2gpt: QQ tools for Codex (Streamable HTTP MCP) ----',
    '[mcp_servers.qq2gpt]',
    `url = ${tomlString(`${base}/mcp`)}`,
    `http_headers = { Authorization = ${tomlString(`Bearer ${token}`)} }`,
  ].join('\n');
  const stdioSnippet = process.env.QQ2GPT_DESKTOP === '1' ? [
    '[mcp_servers.qq2gpt]',
    `command = ${tomlString(toPosix(process.execPath))}`,
    `args = [${tomlString(toPosix(path.join(projectRoot, 'scripts', 'mcp-desktop.mjs')))}]`,
    'tool_timeout_sec = 60',
  ].join('\n') : [
    '# ---- qq2gpt: QQ tools for Codex (stdio MCP, starts its own server) ----',
    '[mcp_servers.qq2gpt]',
    `command = ${tomlString(toPosix(process.execPath))}`,
    `args = ["--env-file-if-exists=${toPosix(envFilePath())}", ${tomlString(toPosix(path.join(projectRoot, 'dist', 'index.js')))}]`,
  ].join('\n');
  return { httpSnippet, stdioSnippet };
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Insert or replace one [mcp_servers.<name>] TOML table (plus its sub-tables), preserving the rest of the file. */
function upsertMcpServerTable(text: string, name: string, block: string): string {
  const escaped = escapeRe(name);
  const topHeader = new RegExp(`^\\s*\\[mcp_servers\\.${escaped}\\]\\s*(#.*)?$`);
  const anyServerHeader = new RegExp(`^\\s*\\[mcp_servers\\.${escaped}(\\]|\\.)`);
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => topHeader.test(l));
  let before: string[];
  let after: string[];
  if (start >= 0) {
    let end = start + 1;
    while (end < lines.length && !/^\s*\[/.test(lines[end])) end++;
    while (end < lines.length && anyServerHeader.test(lines[end])) {
      end++;
      while (end < lines.length && !/^\s*\[/.test(lines[end])) end++;
    }
    before = lines.slice(0, start);
    after = lines.slice(end);
  } else {
    before = lines;
    after = [];
  }
  const head = before.join('\n').replace(/\s+$/, '');
  const tail = after.join('\n').replace(/^\s+/, '').replace(/\s+$/, '');
  const parts = [head, block, tail].filter((p) => p.trim() !== '');
  return `${parts.join('\n\n')}\n`;
}

const HELP = {
  name: 'qq2gpt',
  usage: 'Every route also works with "Authorization: Bearer <MCP_AUTH_TOKEN>" at /api/<route> instead of /api/<token>/<route>.',
  endpoints: {
    'GET /tools': 'OpenAI function-calling tool list: [{type:"function", function:{name, description, parameters}}].',
    'POST /call': '{name, arguments} → run one tool; returns {ok:true, result} (or {ok:true, text, image:{mimeType,dataBase64}}).',
    'GET /messages?since=SEQ&limit=100&wait=0&include_self=false&target=group:<id>|qq:<id>': 'Whitelisted QQ messages, oldest first. Omit since the first time, then pass latest_seq back as since. wait=seconds long-polls (max 60).',
    'POST /send': '{target, text?, image?, voice?, video?, file?, caption?, reply_to?, mention?, as_sticker?, thumb?, name?, folder_id?} → send text/image/voice/video/file in one call.',
    'GET /owner?since=SEQ&wait=25': 'Long-poll private owner messages. Optional owner_qq for multiple owners.',
    'POST /owner': '{text, owner_qq?} → send literal text privately to the owner.',
    'GET /policy': 'Owner QQ, whitelist rules, connection status and how many events were blocked.',
    'POST /policy': '{owner_qq?, user_whitelist?, group_whitelist?} → update owner/whitelist live and persist to .env (WebUI).',
    'GET /settings': 'WebUI state: policy, connection, AI bridge settings (key masked), env/Codex config paths.',
    'POST /permissions': '{desktop, poke_send, zone_read, zone_post, zone_visibility: 4|64} → save scoped actions and revoke pending approvals.',
    'POST /ai-config': '{provider, base_url?, model, api_key?, clear_api_key?, vision?, timeout_ms?} → write AI bridge settings to .env.',
    'POST /ai-test': '{provider, base_url?, model?, api_key?} → probe the model endpoint (GET /models or /api/tags).',
    'GET /codex': 'Codex MCP config snippets (Streamable HTTP + stdio) and target config.toml path.',
    'POST /codex/apply': '{mode?: "http"|"stdio"} → write [mcp_servers.qq2gpt] into the Codex config.toml (backs it up first).',
  },
};

function isPoke(e: any): boolean {
  const self = Number(e.self_id ?? onebot.selfId);
  return !!self && e.post_type === 'notice' && e.notice_type === 'notify' && e.sub_type === 'poke'
    && Number(e.target_id) === self && !!Number(e.user_id) && Number(e.user_id) !== self;
}

function pickChatMessages(since: number | undefined, target: string | undefined, limit: number, includeSelf: boolean, pokes: boolean): any[] {
  const matches = onebot.events.filter((e) => (isMsg(e) || (pokes && isPoke(e)))
    && (includeSelf || e.user_id !== e.self_id)
    && (!target || chatKeyOf(e) === target)
    && (since === undefined || e._seq > since));
  return since === undefined ? matches.slice(-limit) : matches.slice(0, limit);
}

export async function handleApi(route: string, req: http.IncomingMessage, res: http.ServerResponse, token?: string): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://x');
  const qs = url.searchParams;
  const method = req.method ?? 'GET';
  try {
    if (route === '/' || route === '' || route === '/help') {
      if (method !== 'GET') { json(res, 405, { ok: false, error: 'GET only' }); return true; }
      json(res, 200, HELP);
      return true;
    }

    if (route === '/policy' && method === 'GET') {
      json(res, 200, { ok: true, ...policySummary(), listener_active: !!currentListener(), latest_seq: onebot.latestSeq(), connected: onebot.connected, self_qq: onebot.selfId, blocked_events: onebot.blockedEvents });
      return true;
    }

    if (route === '/owner-token' && method === 'POST') {
      const body = await readJson(req);
      const value = body?.revoke === true ? '' : randomBytes(32).toString('hex');
      updateEnvFile(envFilePath(), { OWNER_AGENT_TOKEN: value });
      process.env.OWNER_AGENT_TOKEN = value;
      json(res, 200, { ok: true, token: value });
      return true;
    }

    if (route === '/owner' && (method === 'GET' || method === 'POST')) {
      try {
        const args = method === 'GET' ? Object.fromEntries(qs) : await readJson(req);
        const result = await runTool(method === 'GET' ? 'owner_wait' : 'owner_send', args ?? {});
        json(res, 200, { ok: true, ...result });
      } catch (e) { json(res, 400, { ok: false, error: errText(e) }); }
      return true;
    }

    if (route === '/settings' && method === 'GET') {
      json(res, 200, {
        ok: true,
        version: VERSION,
        policy: policySummary(),
        connection: { connected: onebot.connected, self_qq: onebot.selfId ?? null, blocked_events: onebot.blockedEvents },
        listener_active: !!currentListener(),
        agent_token_set: !!process.env.OWNER_AGENT_TOKEN,
        ai: aiSettings(),
        paths: { env_file: envFilePath(), codex_config: codexConfigPath() },
        server: { base_url: requestBase(req) },
      });
      return true;
    }

    if (route === '/policy' && method === 'POST') {
      const body = (await readJson(req)) ?? {};
      try {
        applyPolicy({
          ownerQQ: body.owner_qq ?? body.ownerQQ,
          userWhitelist: body.user_whitelist ?? body.userWhitelist,
          groupWhitelist: body.group_whitelist ?? body.groupWhitelist,
        });
      } catch (e) { json(res, 400, { ok: false, error: errText(e) }); return true; }
      clearProposals();
      const p = policySummary();
      const file = envFilePath();
      try {
        updateEnvFile(file, {
          QQ_OWNER_QQ: p.owner_qq.join(','),
          QQ_USER_WHITELIST: p.user_whitelist.join(','),
          QQ_GROUP_WHITELIST: p.group_whitelist.join(','),
        });
      } catch (e) {
        json(res, 500, { ok: false, error: `已即时生效，但写入 ${file} 失败：${errText(e)}` });
        return true;
      }
      json(res, 200, { ok: true, policy: p, env_file: file });
      return true;
    }

    if (route === '/behaviors' && (method === 'GET' || method === 'POST')) {
      const items = [...behaviors.map(b => ({ ...b, locked: false, description: '' })),
        ...tools.map(t => ({ id: 'tool:' + t.name, name: t.name,
          group: 'MCP · ' + t.category, locked: !permitted(t), description: t.description }))];
      if (method === 'POST') {
        const blocked = (await readJson(req))?.blocked;
        const ids = new Set(items.map(t => t.id));
        if (!Array.isArray(blocked) || blocked.length > ids.size || blocked.some(id => !ids.has(id))) {
          json(res, 400, { ok: false, error: '行为列表无效，请重新加载' }); return true;
        }
        const updates = { QQ_BEHAVIOR_BLOCKS: [...new Set<string>(blocked)].map(id => id.replace(/^ai:/, '')).join(',') };
        updateEnvFile(envFilePath(), updates);
        Object.assign(process.env, updates);
        clearProposals();
      }
      json(res, 200, { ok: true, items: items.map(t => ({ ...t, blocked: !allowed(t.id.replace(/^ai:/, '')) })) });
      return true;
    }

    if (route === '/permissions' && method === 'POST') {
      const b = await readJson(req);
      const flags = ['desktop','poke_send','zone_read','zone_post'];
      if (!b || flags.some(k => typeof b[k] !== 'boolean') || ![4,64].includes(b.zone_visibility)) {
        json(res, 400, { ok: false, error: '请检查所有授权开关和可见范围' }); return true;
      }
      const updates: Record<string,string> = { AI_ZONE_VISIBILITY: String(b.zone_visibility) };
      for (const k of flags) updates['AI_' + k.toUpperCase()] = b[k] ? '1' : '0';
      updateEnvFile(envFilePath(), updates);
      Object.assign(process.env, updates);
      clearProposals();
      json(res, 200, { ok: true, ai: aiSettings() });
      return true;
    }

    if (route === '/ai-config' && method === 'POST') {
      const b = (await readJson(req)) ?? {};
      const provider = String(b.provider ?? '').toLowerCase();
      if (provider !== 'openai' && provider !== 'ollama') { json(res, 400, { ok: false, error: 'provider must be "openai" or "ollama"' }); return true; }
      const model = String(b.model ?? '').trim();
      if (!model) { json(res, 400, { ok: false, error: 'model is required' }); return true; }
      const rawBase = String(b.base_url ?? '').trim().replace(/\/+$/, '');
      if (rawBase && !/^https?:\/\//i.test(rawBase)) { json(res, 400, { ok: false, error: 'base_url must start with http:// or https://' }); return true; }
      const updates: Record<string, string> = {
        AI_PROVIDER: provider,
        AI_MODEL: model,
        AI_VISION: b.vision ? '1' : '0',
      };
      if (b.persona !== undefined) {
        if (typeof b.persona !== 'string' || b.persona.length > 4000 || b.persona.includes('\0')) {
          json(res, 400, { ok: false, error: '人设应为不超过 4000 字符的文本' }); return true;
        }
        updates.AI_PERSONA_B64 = Buffer.from(b.persona.trim(), 'utf8').toString('base64');
      }
      const imageModel = String(b.image_model || aiSettings().image_model).trim();
      if (!/^[a-zA-Z0-9_.:/-]{1,128}$/.test(imageModel)) {
        json(res, 400, { ok: false, error: '请检查图片模型名称' }); return true;
      }
      updates.AI_IMAGE_MODEL = imageModel;
      const mode = b.group_mode ?? aiSettings().group_mode;
      const keywords = String(b.keywords ?? aiSettings().keywords).trim();
      if (!['mention','smart','keywords','all','off'].includes(mode) ||
          (mode === 'keywords' && !keywords.split(/[,，]/).some(k => k.trim())) ||
          keywords.length > 250 || /[\r\n"'\\\x60]/.test(keywords) || /[\r\n"'\\\x60]/.test(model + rawBase + (b.api_key ?? ''))) {
        json(res, 400, { ok: false, error: '请检查回复模式和关键词，配置项不能含引号、反斜线或换行' }); return true;
      }
      updates.AI_GROUP_MODE = mode;
      updates.AI_KEYWORDS = keywords;
      for (const [field, min, max] of [['split_size',30,1200], ['split_delay_ms',0,3000]] as const) {
        if (b[field] === undefined) continue;
        const n = b[field];
        if (!Number.isInteger(n) || n < min || n > max) {
          json(res, 400, { ok: false, error: field + ' must be within ' + min + '–' + max }); return true;
        }
        updates['AI_' + field.toUpperCase()] = String(n);
      }
      for (const k of ['mention_sender','send_images','draw','enabled','poke','owner_agent','commands']) {
        if (typeof b[k] === 'boolean') updates['AI_' + k.toUpperCase()] = b[k] ? '1' : '0';
      }
      if (provider === 'openai' && rawBase && rawBase !== aiSettings().openai_base_url.replace(/\/+$/, '')) updates.OPENAI_API_KEY = '';
      if (provider === 'openai' && rawBase) updates.OPENAI_BASE_URL = rawBase;
      if (provider === 'ollama' && rawBase) updates.OLLAMA_URL = rawBase;
      const timeout = Number(b.timeout_ms);
      if (Number.isFinite(timeout) && timeout >= 1000) updates.AI_TIMEOUT_MS = String(Math.floor(timeout));
      if (provider === 'openai' && !b.clear_api_key && typeof b.api_key === 'string' && b.api_key.trim() !== '') updates.OPENAI_API_KEY = b.api_key.trim();
      else if (b.clear_api_key === true) updates.OPENAI_API_KEY = '';
      const file = envFilePath();
      try {
        updateEnvFile(file, updates);
      } catch (e) { json(res, 500, { ok: false, error: `写入 ${file} 失败：${errText(e)}` }); return true; }
      for (const [k, v] of Object.entries(updates)) process.env[k] = v;
      json(res, 200, { ok: true, ai: aiSettings(), env_file: file, note: '已写入 .env；运行中的桥将在下一批消息前读取配置' });
      return true;
    }

    if (route === '/ai-test' && method === 'POST') {
      const b = (await readJson(req)) ?? {};
      const provider = String(b.provider ?? (process.env.AI_PROVIDER || 'ollama')).toLowerCase();
      const base = String(b.base_url || (provider === 'openai' ? process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1' : process.env.OLLAMA_URL || 'http://127.0.0.1:11434')).trim().replace(/\/+$/, '');
      if (!/^https?:\/\//i.test(base)) { json(res, 400, { ok: false, error: 'base_url must start with http:// or https://' }); return true; }
      const key = (typeof b.api_key === 'string' && b.api_key.trim()) || (!b.clear_api_key && base === aiSettings().openai_base_url.replace(/\/+$/, '') ? process.env.OPENAI_API_KEY : '') || '';
      const url = provider === 'ollama' ? `${base}/api/tags` : `${base}/models`;
      const started = Date.now();
      try {
        const r = await fetch(url, {
          headers: provider === 'openai' && key ? { authorization: `Bearer ${key}` } : {},
          redirect: 'error', signal: AbortSignal.timeout(10000),
        });
        const text = await r.text();
        let models: string[] = [];
        try {
          const j = JSON.parse(text);
          models = provider === 'ollama'
            ? (j.models ?? []).map((m: any) => String(m.name ?? m.model ?? '')).filter(Boolean)
            : (j.data ?? []).map((m: any) => String(m.id ?? '')).filter(Boolean);
        } catch { /* non-JSON body */ }
        const wanted = String(b.model ?? '').trim();
        json(res, 200, {
          ok: true, reachable: r.ok, status: r.status, ms: Date.now() - started, url,
          models: models.slice(0, 30), model_found: wanted ? models.includes(wanted) : undefined,
          error: r.ok ? undefined : text.slice(0, 300),
        });
      } catch (e) {
        json(res, 200, { ok: true, reachable: false, ms: Date.now() - started, url, error: errText(e) });
      }
      return true;
    }

    if (route === '/codex' && method === 'GET') {
      const authToken = token || process.env.MCP_AUTH_TOKEN || '';
      const base = requestBase(req);
      const { httpSnippet, stdioSnippet } = codexSnippets(authToken, base);
      const file = codexConfigPath();
      let configured = false;
      try { configured = fs.existsSync(file) && /^\s*\[mcp_servers\.qq2gpt\]/m.test(fs.readFileSync(file, 'utf8')); } catch { /* unreadable */ }
      json(res, 200, { ok: true, config_path: file, configured, base_url: base, http_snippet: httpSnippet, stdio_snippet: stdioSnippet, note: '写入后重启 Codex 生效' });
      return true;
    }

    if (route === '/codex/apply' && method === 'POST') {
      const b = (await readJson(req)) ?? {};
      const mode = b.mode === 'stdio' ? 'stdio' : 'http';
      const authToken = token || process.env.MCP_AUTH_TOKEN || '';
      const base = requestBase(req);
      const { httpSnippet, stdioSnippet } = codexSnippets(authToken, base);
      const block = mode === 'stdio' ? stdioSnippet : httpSnippet;
      const file = codexConfigPath();
      try {
        let original = '';
        let existed = false;
        try { original = fs.readFileSync(file, 'utf8'); existed = true; } catch (e) {
          if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
        }
        let backup: string | undefined;
        if (existed) {
          backup = `${file}.qq2gpt.bak-${new Date().toISOString().replace(/[:.]/g, '-')}`;
          fs.copyFileSync(file, backup);
        }
        const next = upsertMcpServerTable(original, 'qq2gpt', block);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmp, next, 'utf8');
        fs.renameSync(tmp, file);
        json(res, 200, { ok: true, path: file, backup, mode, note: '已写入；重启 Codex 生效' });
      } catch (e) {
        json(res, 500, { ok: false, error: errText(e) });
      }
      return true;
    }

    if (route === '/tools' && method === 'GET') {
      json(res, 200, {
        ok: true,
        tools: tools.filter(enabled).map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })),
      });
      return true;
    }

    if (route === '/call' && method === 'POST') {
      const body = (await readJson(req)) ?? {};
      const name = String(body.name ?? body.tool ?? '');
      const t = getTool(name);
      if (!t || !enabled(t)) { json(res, 404, { ok: false, error: `unknown or disabled tool: ${name}` }); return true; }
      try {
        const out = await t.handler(body.arguments ?? body.args ?? {});
        if (out && typeof out === 'object' && '__image' in (out as any)) {
          const img = (out as any).__image;
          json(res, 200, { ok: true, text: (out as any).text, image: { mimeType: img.mimeType, dataBase64: img.data } });
        } else json(res, 200, { ok: true, result: out });
      } catch (e) { json(res, 400, { ok: false, error: errText(e) }); }
      return true;
    }

    if (route === '/messages' && method === 'GET') {
      const limit = Math.min(Math.max(Number(qs.get('limit') || 100), 1), 500);
      const waitSec = Math.min(Math.max(Number(qs.get('wait') || 0), 0), 60);
      const includeSelf = /^(1|true|yes)$/i.test(qs.get('include_self') || '');
      const sinceRaw = qs.get('since');
      const since = sinceRaw == null || sinceRaw === '' ? undefined : Number(sinceRaw);
      if (since !== undefined && !Number.isFinite(since)) { json(res, 400, { ok: false, error: 'since must be a number' }); return true; }
      let only: string | undefined;
      const targetRaw = qs.get('target');
      if (targetRaw) {
        const t = await resolveTarget(targetRaw);
        if (t.type === 'group' && !isGroupAllowed(t.id)) { json(res, 403, { ok: false, error: `group ${t.id} is not in QQ_GROUP_WHITELIST` }); return true; }
        if (t.type === 'private' && !isUserAllowed(t.id)) { json(res, 403, { ok: false, error: `QQ ${t.id} is not in QQ_USER_WHITELIST and is not the owner` }); return true; }
        only = `${t.type === 'group' ? 'group' : 'qq'}:${t.id}`;
      }
      await onebot.ready();
      const pokes = qs.get('include_pokes') === '1';
      let picked = pickChatMessages(since, only, limit, includeSelf, pokes);
      if (!picked.length && waitSec > 0) {
        const floor = since ?? onebot.latestSeq();
        const ev = await onebot.waitFor((e) => (isMsg(e) || (pokes && isPoke(e))) && e._seq > floor
          && (includeSelf || e.user_id !== e.self_id)
          && (!only || chatKeyOf(e) === only), waitSec * 1000);
        if (ev) picked = pickChatMessages(floor, only, limit, includeSelf, pokes);
      }
      json(res, 200, { ok: true, latest_seq: picked.length === limit && since !== undefined ? picked[picked.length - 1]._seq : onebot.latestSeq(), messages: picked.map((e) => ({
        seq: e._seq, ...compactMessage(e),
        ...(isPoke(e) ? { interaction: 'poke', message_id: 'poke:' + e._seq, text: '[戳了戳你]' } : {}),
      })) });
      return true;
    }

    if (route === '/send' && method === 'POST') {
      const body = (await readJson(req)) ?? {};
      const target = body.target;
      if (target === undefined || target === null || target === '') { json(res, 400, { ok: false, error: 'target is required (e.g. "group:123" or "qq:123")' }); return true; }
      const results: any[] = [];
      try {
        if (body.text !== undefined && body.text !== '') results.push({ kind: 'text', ...(await runTool('send_text', { target, text: body.text, reply_to: body.reply_to, mention: body.mention })) });
        if (body.image !== undefined && body.image !== '') results.push({ kind: 'image', ...(await runTool('send_image', { target, image: body.image, caption: body.caption, as_sticker: body.as_sticker })) });
        if (body.voice !== undefined && body.voice !== '') results.push({ kind: 'voice', ...(await runTool('send_voice', { target, file: body.voice })) });
        if (body.video !== undefined && body.video !== '') results.push({ kind: 'video', ...(await runTool('send_video', { target, file: body.video, thumb: body.thumb })) });
        if (body.file !== undefined && body.file !== '') results.push({ kind: 'file', ...(await runTool('send_file', { target, file: body.file, name: body.name, folder_id: body.folder_id })) });
        if (!results.length) { json(res, 400, { ok: false, error: 'provide at least one of text, image, voice, video, file' }); return true; }
      } catch (e) { json(res, 400, { ok: false, error: errText(e) }); return true; }
      json(res, 200, { ok: true, to: target, results });
      return true;
    }

    json(res, 404, { ok: false, error: `unknown API route: ${method} ${route}` });
    return true;
  } catch (e) {
    json(res, 500, { ok: false, error: errText(e) });
    return true;
  }
}

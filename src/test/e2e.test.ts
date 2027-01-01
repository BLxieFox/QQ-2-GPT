/* Offline end-to-end: a fake OneBot v11 WebSocket server + the real MCP server over Streamable HTTP. */
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';

const TOKEN = 'test-onebot-token';
const MCP_TOKEN = 'x'.repeat(32);
const calls: { action: string; params: any }[] = [];
let sock: WebSocket | undefined;
let wss: WebSocketServer;
let httpSrv: any;
let base = '';
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'qq2gpt-e2e-'));
const envFile = path.join(tmpDir, '.env');
const codexFile = path.join(tmpDir, 'codex-config.toml');

const friends = [{ user_id: 10001, nickname: 'Alice', remark: '小爱' }, { user_id: 10002, nickname: 'Bob', remark: '' }];
const groups = [{ group_id: 20001, group_name: '测试群', member_count: 3 }];
const hist = [
  { message_id: 1, time: 1763700000, user_id: 10001, message_type: 'private', sender: { nickname: 'Alice' }, message: [{ type: 'text', data: { text: 'hi ' } }, { type: 'face', data: { id: '14' } }] },
  { message_id: 2, time: 1763700060, user_id: 99999, self_id: 99999, message_type: 'private', sender: { nickname: 'Me' }, message: [{ type: 'image', data: { url: 'https://x/y.png' } }] },
];

function reply(action: string, params: any) {
  switch (action) {
    case 'get_login_info': return { user_id: 99999, nickname: 'Me' };
    case 'get_qzone_feeds': return { feeds: [{ content: '晚霞', html: 'should-not-leak' }, { content: '云' }] };
    case 'send_qzone_msg': return { tid: 'mock-only' };
    case 'get_status': return { online: true, good: true };
    case 'get_friend_list': return friends;
    case 'get_group_list': return groups;
    case 'get_friend_msg_history': return { messages: hist };
    case 'get_msg': return params.message_id === 555
      ? { message_id: 555, group_id: 20002, user_id: 10002, message_type: 'group', message: [{ type: 'text', data: { text: 'secret' } }] }
      : hist[0];
    case 'send_msg': return { message_id: 777 };
    case 'get_group_member_list': return [{ user_id: 1, nickname: 'm' }];
    default: return null;
  }
}

before(async () => {
  wss = new WebSocketServer({ port: 0 });
  wss.on('connection', (ws, req) => {
    assert.equal(req.headers.authorization, `Bearer ${TOKEN}`);
    sock = ws;
    ws.on('message', (raw) => {
      const m = JSON.parse(raw.toString());
      calls.push({ action: m.action, params: m.params });
      if (m.action === 'fail_me') return ws.send(JSON.stringify({ status: 'failed', retcode: 1400, wording: 'bad', echo: m.echo }));
      if (m.action === 'send_msg' && JSON.stringify(m.params).includes('__sim_kick__')) {
        return ws.send(JSON.stringify({ status: 'failed', retcode: 1200, wording: '你已被移出群聊', echo: m.echo }));
      }
      ws.send(JSON.stringify({ status: 'ok', retcode: 0, data: reply(m.action, m.params), echo: m.echo }));
    });
  });
  await new Promise((r) => wss.once('listening', r));
  process.env.ONEBOT_WS_URL = `ws://127.0.0.1:${(wss.address() as any).port}/`;
  process.env.ONEBOT_ACCESS_TOKEN = TOKEN;
  process.env.QQ_OWNER_QQ = '10001';
  process.env.QQ_USER_WHITELIST = '10001,10003';
  process.env.QQ_GROUP_WHITELIST = '20001';
  process.env.QQ2GPT_ENV_FILE = envFile;
  process.env.CODEX_CONFIG = codexFile;
  const { buildServer, loadTools } = await import('../index.js');
  const { startHttpServer } = await import('../remote/http.js');
  const { servePages } = await import('../remote/pages.js');
  const { onebot } = await import('../onebot.js');
  loadTools();
  httpSrv = await startHttpServer({ host: '127.0.0.1', port: 0, token: MCP_TOKEN, buildServer, pages: servePages });
  base = `http://127.0.0.1:${httpSrv.address().port}`;
  onebot.start();
  await onebot.ready();
});

after(() => { httpSrv?.close(); wss?.close(); setTimeout(() => process.exit(0), 50).unref(); });

let sid = ''; let id = 1;
async function rpc(method: string, params: any = {}, auth = `/mcp/${MCP_TOKEN}`) {
  const r = await fetch(base + auth, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(sid ? { 'mcp-session-id': sid } : {}) },
    body: JSON.stringify({ jsonrpc: '2.0', id: id++, method, params }),
  });
  if (r.headers.get('mcp-session-id')) sid = r.headers.get('mcp-session-id')!;
  const text = await r.text();
  if (r.status !== 200) return { status: r.status, text };
  const line = text.split('\n').find((l) => l.startsWith('data: '));
  return { status: 200, body: JSON.parse(line ? line.slice(6) : text) };
}
const callTool = async (name: string, args: any = {}) => {
  const r = await rpc('tools/call', { name, arguments: args });
  return r.body.result as { isError?: boolean; content: any[] };
};
const text = (r: any) => r.content[0].text as string;

test('rejects requests without the token', async () => {
  const r = await rpc('initialize', {}, '/mcp/wrong-token-wrong-token-wrong');
  assert.equal(r.status, 401);
});

test('initialize + list tools', async () => {
  const r = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } });
  assert.equal(r.status, 200);
  assert.match(r.body.result.instructions, /QQ/);
  const l = await rpc('tools/list');
  const names = l.body.result.tools.map((t: any) => t.name);
  assert.ok(names.length > 250, `only ${names.length} tools`);
  for (const n of ['send_text', 'read_chat', 'send_qzone_msg', 'qzone_visitors', 'get_group_member_list', 'send_group_notice', 'qq_login']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes('_send_group_notice') && !names.includes('get_recent_contact'));
});

test('catalog tool passes params and coerces numeric strings', async () => {
  const r = await callTool('get_group_member_list', { group_id: '20001' });
  assert.ok(!r.isError, text(r));
  assert.deepEqual(calls.at(-1), { action: 'get_group_member_list', params: { group_id: 20001 } });
});

test('send_group_notice maps to _send_group_notice', async () => {
  await callTool('send_group_notice', { group_id: 20001, content: 'hello' });
  assert.equal(calls.at(-1)!.action, '_send_group_notice');
});

test('OneBot failures become tool errors', async () => {
  const r = await callTool('onebot_call', { action: 'fail_me' });
  assert.ok(r.isError);
  assert.match(text(r), /retcode 1400/);
});

test('send_text resolves a friend by remark and builds segments', async () => {
  const r = await callTool('send_text', { target: '小爱', text: 'hey [@10002] [face:1]', reply_to: 5 });
  assert.ok(!r.isError, text(r));
  const c = calls.at(-1)!;
  assert.equal(c.action, 'send_msg');
  assert.equal(c.params.user_id, 10001);
  assert.deepEqual(c.params.message.map((s: any) => s.type), ['reply', 'text', 'at', 'text', 'face']);
  assert.match(text(r), /777/);
});

test('ambiguous / unknown names give helpful errors', async () => {
  const r = await callTool('send_text', { target: 'nobody-here', text: 'x' });
  assert.ok(r.isError);
  assert.match(text(r), /find_contact/);
});

test('read_chat renders readable lines', async () => {
  const r = await callTool('read_chat', { target: 'qq:10001', count: 10 });
  const out = JSON.parse(text(r));
  assert.equal(out.count, 2);
  assert.match(out.messages[0], /^#1 2025-11-21 \d\d:\d\d:\d\d Alice\(10001\) \[主人\]: hi \[表情14\]$/);
  assert.match(out.messages[1], /\[图片 https:\/\/x\/y\.png\]/);
  assert.ok(!out.messages[1].includes('[主人]'));
});

test('live events: get_unread, list_recent_chats, wait_for_message', async () => {
  const ev = { post_type: 'message', message_type: 'group', group_id: 20001, user_id: 10002, self_id: 99999, message_id: 9, time: 1763700100, sender: { nickname: 'Bob', card: 'B' }, message: [{ type: 'text', data: { text: 'ping' } }] };
  const waiting = callTool('wait_for_message', { target: 'group:20001', contains: 'pong', timeout_seconds: 5 });
  sock!.send(JSON.stringify(ev));
  setTimeout(() => sock!.send(JSON.stringify({ ...ev, message_id: 10, message: [{ type: 'text', data: { text: 'pong!' } }] })), 100);
  const w = JSON.parse(text(await waiting));
  assert.equal(w.message_id, 10);
  const recent = JSON.parse(text(await callTool('list_recent_chats')));
  assert.equal(recent[0].chat, 'group:20001');
  assert.equal(recent[0].name, '测试群');
  const unread = JSON.parse(text(await callTool('get_unread')));
  assert.match(unread['group:20001'][0], /B\(10002\): ping/);
  assert.match(text(await callTool('get_unread')), /No unread/);
});

test('get_events filters by type', async () => {
  sock!.send(JSON.stringify({ post_type: 'notice', notice_type: 'group_recall', group_id: 20001, operator_id: 1, message_id: 9 }));
  await new Promise((r) => setTimeout(r, 100));
  const r = JSON.parse(text(await callTool('get_events', { types: ['notice.group_recall'] })));
  assert.equal(r.events.length, 1);
  assert.equal(r.events[0].type, 'notice.group_recall');
});

test('owner QQ is recognised via get_owner and message records', async () => {
  const o = JSON.parse(text(await callTool('get_owner', { qq: 10001 })));
  assert.deepEqual(o.owner_qq, ['10001']);
  assert.equal(o.self_is_owner, false);
  assert.deepEqual(o.check, { qq: '10001', is_owner: true, private_allowed: true });
  const b = JSON.parse(text(await callTool('get_owner', { qq: 10002 })));
  assert.deepEqual(b.check, { qq: '10002', is_owner: false, private_allowed: false });
});

test('outbound actions outside the whitelist are denied', async () => {
  const before = calls.length;
  const r1 = await callTool('send_text', { target: 'qq:10002', text: 'nope' });
  assert.ok(r1.isError);
  assert.match(text(r1), /QQ_USER_WHITELIST/);
  const r2 = await callTool('onebot_call', { action: 'send_msg', params: { message_type: 'group', group_id: 20002, message: 'x' } });
  assert.ok(r2.isError);
  assert.match(text(r2), /QQ_GROUP_WHITELIST/);
  const r3 = await callTool('onebot_call', { action: 'get_group_member_list', params: { group_id: 20002 } });
  assert.ok(r3.isError);
  assert.equal(calls.length, before, 'no denied action may reach the QQ runtime');
});

test('inbound events outside the whitelist are dropped; owner messages marked', async () => {
  const evBase = { post_type: 'message', self_id: 99999, time: 1763700200, message: [{ type: 'text', data: { text: 'x' } }] };
  sock!.send(JSON.stringify({ ...evBase, message_type: 'private', user_id: 10002, message_id: 21, sender: { nickname: 'Bob' } }));
  sock!.send(JSON.stringify({ ...evBase, message_type: 'private', user_id: 10001, message_id: 22, sender: { nickname: 'Alice' } }));
  sock!.send(JSON.stringify({ ...evBase, message_type: 'group', group_id: 20002, user_id: 10001, message_id: 23, sender: { nickname: 'Alice' } }));
  sock!.send(JSON.stringify({ ...evBase, message_type: 'group', group_id: 20001, user_id: 10001, message_id: 24, sender: { nickname: 'Alice' } }));
  await new Promise((r) => setTimeout(r, 150));
  const ev = JSON.parse(text(await callTool('get_events', { limit: 500 })));
  assert.ok(!ev.events.some((e: any) => [21, 23].includes(e.message_id)));
  const owner = ev.events.find((e: any) => e.message_id === 22);
  assert.ok(owner && owner.is_owner === true && owner.sender_qq === 10001);
  const m = ev.events.find((e: any) => e.message_id === 24);
  assert.equal(m.is_owner, true);
  const policy = await (await fetch(`${base}/api/${MCP_TOKEN}/policy`)).json();
  assert.ok(policy.blocked_events >= 2);
  const qq10001 = JSON.parse(text(await callTool('get_unread', { target: 'qq:10001' })));
  assert.match(qq10001['qq:10001'][0], /\[主人\]: x$/);
});

test('get_msg on a non-whitelisted group is rejected after fetching', async () => {
  const r = await callTool('onebot_call', { action: 'get_msg', params: { message_id: 555 } });
  assert.ok(r.isError);
  assert.match(text(r), /QQ_GROUP_WHITELIST/);
});

test('REST API: tools, call, send, messages, policy', async () => {
  const auth = await fetch(`${base}/api/wrong-token-wrong-token-wrong/tools`);
  assert.equal(auth.status, 401);
  const toolsRes = await (await fetch(`${base}/api/${MCP_TOKEN}/tools`)).json();
  const names = toolsRes.tools.map((t: any) => t.function.name);
  assert.ok(names.includes('send_voice') && names.includes('send_image') && names.includes('get_owner'));
  assert.equal(toolsRes.tools[0].type, 'function');
  assert.equal(toolsRes.tools[0].function.parameters.type, 'object');

  const call = await (await fetch(`${base}/api/${MCP_TOKEN}/call`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'send_text', arguments: { target: 'qq:10001', text: 'via api' } }),
  })).json();
  assert.equal(call.ok, true);
  assert.equal(call.result.sent, true);
  assert.equal(calls.at(-1)!.action, 'send_msg');
  assert.equal(calls.at(-1)!.params.user_id, 10001);

  const send = await (await fetch(`${base}/api/${MCP_TOKEN}/send`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ target: 'group:20001', text: 'caption', image: 'https://x/y.png', voice: 'https://x/y.mp3' }),
  })).json();
  assert.equal(send.ok, true);
  assert.deepEqual(send.results.map((r: any) => r.kind), ['text', 'image', 'voice']);
  const kinds = calls.slice(-3).map((c) => c.params.message.map((s: any) => s.type));
  assert.deepEqual(kinds, [['text'], ['image'], ['record']]);

  const denied = await fetch(`${base}/api/${MCP_TOKEN}/send`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ target: 'group:20002', text: 'nope' }),
  });
  assert.equal(denied.status, 400);
  assert.match((await denied.json()).error, /QQ_GROUP_WHITELIST/);

  const msgs = await (await fetch(`${base}/api/${MCP_TOKEN}/messages?since=0&target=group:20001&include_self=true`)).json();
  assert.equal(msgs.ok, true);
  assert.ok(msgs.messages.some((m: any) => m.message_id === 24 && m.sender_qq === 10001 && m.is_owner === true));
  assert.ok(!msgs.messages.some((m: any) => m.message_id === 23));

  const secret = await fetch(`${base}/api/${MCP_TOKEN}/messages?since=0&target=qq:10002`);
  assert.equal(secret.status, 403);

  const policy = await (await fetch(`${base}/api/policy`, { headers: { authorization: `Bearer ${MCP_TOKEN}` } })).json();
  assert.deepEqual(policy.owner_qq, ['10001']);
  assert.equal(policy.connected, true);
});

test('login page script is valid JavaScript', async () => {
  const { loginPages } = await import('../remote/login-page.js');
  let out = '';
  await loginPages('/', { url: '/' } as any, { writeHead() {}, end(b: string) { out = b; } } as any);
  const js = /<script>([\s\S]*)<\/script>/.exec(out)![1];
  assert.doesNotThrow(() => new Function(js));
});

test('kicked from a whitelisted group: sends are blocked, rejoin clears it, runtime kick errors surface', async () => {
  const baseNotice = { post_type: 'notice', self_id: 99999, time: 1763700300 };
  sock!.send(JSON.stringify({ ...baseNotice, notice_type: 'group_decrease', sub_type: 'kick_me', group_id: 20001, operator_id: 10002, user_id: 99999 }));
  await new Promise((r) => setTimeout(r, 120));
  const before = calls.length;
  const denied = await callTool('send_text', { target: 'group:20001', text: '还在吗' });
  assert.ok(denied.isError);
  assert.match(text(denied), /removed from group 20001/);
  assert.equal(calls.length, before, 'no send_msg may reach QQ after being kicked');
  const policy = await (await fetch(`${base}/api/${MCP_TOKEN}/policy`)).json();
  assert.deepEqual(policy.kicked_groups, ['20001']);

  sock!.send(JSON.stringify({ ...baseNotice, notice_type: 'group_increase', sub_type: 'invite', group_id: 20001, operator_id: 10002, user_id: 99999 }));
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual((await (await fetch(`${base}/api/${MCP_TOKEN}/policy`)).json()).kicked_groups, []);
  const ok = await callTool('send_text', { target: 'group:20001', text: '我回来了' });
  assert.ok(!ok.isError, text(ok));
  assert.equal(calls.at(-1)!.params.group_id, 20001);

  const runtimeKick = await callTool('send_text', { target: 'group:20001', text: '__sim_kick__' });
  assert.ok(runtimeKick.isError);
  assert.match(text(runtimeKick), /你已被移出群聊/);
});

test('WebUI page is served with a parseable script; settings API reports policy, AI and paths', async () => {
  const page = await fetch(`${base}/login/${MCP_TOKEN}/`);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type') || '', /text\/html/);
  const html = await page.text();
  assert.match(html, /QQ-2-GPT 控制台/);
  const js = /<script>([\s\S]*)<\/script>/.exec(html)![1];
  assert.doesNotThrow(() => new Function(js));

  const login = await fetch(`${base}/login/${MCP_TOKEN}/login`);
  assert.equal(login.status, 200);
  assert.match(await login.text(), /QQ MCP 登录/);

  const settings = await (await fetch(`${base}/api/${MCP_TOKEN}/settings`)).json();
  assert.equal(settings.ok, true);
  assert.deepEqual(settings.policy.owner_qq, ['10001']);
  assert.equal(settings.paths.env_file, envFile);
  assert.equal(settings.paths.codex_config, codexFile);
  assert.equal(settings.ai.provider, 'ollama');
  assert.equal(settings.connection.connected, true);
});

test('WebUI policy save applies live and persists to .env; invalid input is rejected', async () => {
  const post = (body: any) => fetch(`${base}/api/${MCP_TOKEN}/policy`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const r = await (await post({ owner_qq: '10001, 10005', user_whitelist: '10001, 10003, 10005', group_whitelist: '20001, 20009' })).json();
  assert.equal(r.ok, true);
  assert.deepEqual(r.policy.owner_qq, ['10001', '10005']);
  const envText = fs.readFileSync(envFile, 'utf8');
  assert.match(envText, /^QQ_OWNER_QQ=10001,10005$/m);
  assert.match(envText, /^QQ_USER_WHITELIST=10001,10003,10005$/m);
  assert.match(envText, /^QQ_GROUP_WHITELIST=20001,20009$/m);

  const sent = await callTool('send_text', { target: 'qq:10005', text: 'newly whitelisted' });
  assert.ok(!sent.isError, text(sent));
  assert.equal(calls.at(-1)!.params.user_id, 10005);

  const bad = await post({ owner_qq: 'abc' });
  assert.equal(bad.status, 400);
  assert.match((await bad.json()).error, /QQ_OWNER_QQ/);
  const live = await (await fetch(`${base}/api/${MCP_TOKEN}/policy`)).json();
  assert.deepEqual(live.owner_qq, ['10001', '10005'], 'invalid update must not change live policy');

  const restore = await (await post({ owner_qq: '10001', user_whitelist: '10001,10003', group_whitelist: '20001' })).json();
  assert.equal(restore.ok, true);
  assert.match(fs.readFileSync(envFile, 'utf8'), /^QQ_GROUP_WHITELIST=20001$/m);
});

test('WebUI AI config writes .env; Codex apply upserts the MCP table with a backup', async () => {
  fs.writeFileSync(codexFile, '# my codex config\nmodel = "x"\n\n[mcp_servers.other]\ncommand = "y"\n');
  const post = (route: string, body: any) => fetch(`${base}/api/${MCP_TOKEN}${route}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  });
  const ai = await (await post('/ai-config', {
    provider: 'openai', base_url: 'http://127.0.0.1:18200/v1', model: 'test-model',
    api_key: 'sk-test-123456789', vision: true, timeout_ms: 180000,
  })).json();
  assert.equal(ai.ok, true);
  assert.equal(ai.ai.model, 'test-model');
  assert.equal(ai.ai.api_key_set, true);
  assert.ok(!JSON.stringify(ai).includes('sk-test-123456789'), 'API key must stay masked');
  const envText = fs.readFileSync(envFile, 'utf8');
  assert.match(envText, /^AI_PROVIDER=openai$/m);
  assert.match(envText, /^AI_MODEL=test-model$/m);
  assert.match(envText, /^OPENAI_BASE_URL=http:\/\/127\.0\.0\.1:18200\/v1$/m);
  assert.match(envText, /^AI_TIMEOUT_MS=180000$/m);
  assert.match(envText, /^AI_VISION=1$/m);
  assert.match(envText, /^QQ_OWNER_QQ=10001$/m, 'unrelated keys survive the update');

  const codex = await (await fetch(`${base}/api/${MCP_TOKEN}/codex`)).json();
  assert.equal(codex.base_url, base);
  assert.match(codex.http_snippet, /\[mcp_servers\.qq2gpt\]/);
  assert.ok(codex.http_snippet.includes(`url = "${base}/mcp"`));
  assert.ok(codex.http_snippet.includes(`Bearer ${MCP_TOKEN}`));

  const applied = await (await post('/codex/apply', { mode: 'http' })).json();
  assert.equal(applied.ok, true);
  assert.ok(applied.backup && fs.existsSync(applied.backup));
  let cfg = fs.readFileSync(codexFile, 'utf8');
  assert.match(cfg, /model = "x"/);
  assert.match(cfg, /\[mcp_servers\.other\]/);
  assert.equal((cfg.match(/\[mcp_servers\.qq2gpt\]/g) || []).length, 1);
  assert.match(cfg, /http_headers = \{ Authorization = "Bearer /);

  const appliedStdio = await (await post('/codex/apply', { mode: 'stdio' })).json();
  assert.equal(appliedStdio.ok, true);
  cfg = fs.readFileSync(codexFile, 'utf8');
  assert.equal((cfg.match(/\[mcp_servers\.qq2gpt\]/g) || []).length, 1, 're-apply replaces instead of duplicating');
  assert.match(cfg, /command = /);
  assert.doesNotMatch(cfg, /http_headers/);
  assert.match(cfg, /\[mcp_servers\.other\]/);
  assert.equal((await (await fetch(`${base}/api/${MCP_TOKEN}/codex`)).json()).configured, true);

  const badAi = await post('/ai-config', { provider: 'openai', model: '' });
  assert.equal(badAi.status, 400);
  const test = await (await post('/ai-test', { provider: 'openai', base_url: 'http://127.0.0.1:1/v1', model: 'test-model' })).json();
  assert.equal(test.ok, true);
  assert.equal(test.reachable, false);
});

test('group rules persist, reject empty keyword lists and clear keys on provider URL changes', async () => {
  const save = (opts: any) => fetch(base + '/api/' + MCP_TOKEN + '/ai-config', {
    method: 'POST', body: JSON.stringify({ provider: 'openai', model: 'test', ...opts })
  });
  assert.equal((await save({ group_mode: 'keywords', keywords: ', ，' })).status, 400);
  assert.equal((await save({ group_mode: 'unknown' })).status, 400);
  const { ai } = await (await save({ group_mode: 'keywords', keywords: '小助手,AI',
    send_images: true, mention_sender: true, base_url: 'https://example.invalid/v1' })).json();
  assert.equal(ai.api_key_set, false);
  assert.equal(ai.send_images, true);
  assert.equal(ai.mention_sender, true);
  assert.equal(ai.group_mode, 'keywords');
  assert.match(fs.readFileSync(envFile, 'utf8'), /AI_GROUP_MODE=keywords/);
});

test('real mentions, image counts and incoming private peer', async () => {
  const { compactMessage } = await import('../format.js');
  const event = { self_id: 123, user_id: 456, message_type: 'private', target_id: 123,
    message: [{ type: 'text', data: { text: '@123' } }, { type: 'at', data: { qq: 'all' } }] };
  assert.equal(compactMessage(event).chat, 'qq:456');
  assert.equal(compactMessage(event).mentioned_self, false);
  const msg = compactMessage({ ...event, group_id: 9, message: [
    { type: 'at', data: { qq: '123' } }, { type: 'image', data: {} }] });
  assert.equal(msg.mentioned_self, true);
  assert.equal(msg.image_count, 1);
});

test('owner MCP and scoped REST read only incoming owner DMs and send literal text', async () => {
  const admin = (path: string, body: any) => fetch(base + '/api/' + MCP_TOKEN + path, { method: 'POST', body: JSON.stringify(body) });
  const { token } = await (await admin('/owner-token', {})).json();
  assert.equal(token.length, 64);
  const headers = { authorization: 'Bearer ' + token };
  const send = (body: any) => fetch(base + '/api/owner', { headers, method: 'POST', body: JSON.stringify(body) });
  assert.equal((await fetch(base + '/api/settings', { headers })).status, 401);
  assert.equal((await send({ owner_qq: 10003, text: 'bad' })).status, 400);
  const cursor = JSON.parse(text(await callTool('owner_wait', { wait: 0 }))).latest_seq;
  const pending = fetch(base + '/api/owner?since=' + cursor + '&wait=2', { headers });
  const ev = { post_type: 'message', message_type: 'private', user_id: 10001, self_id: 99999, message: [{ type: 'text', data: { text: 'owner' } }] };
  sock!.send(JSON.stringify({ ...ev, message_id: 410, user_id: 10003 }));
  sock!.send(JSON.stringify({ ...ev, message_id: 411, message_type: 'group', group_id: 20001 }));
  sock!.send(JSON.stringify({ ...ev, message_id: 413, message: [{ type: 'text', data: { text: '/state' } }] }));
  sock!.send(JSON.stringify({ ...ev, message_id: 412 }));
  const result = await (await pending).json();
  assert.deepEqual(result.messages.map((m: any) => m.message_id), [412]);
  assert.equal((await send({ text: '[image:file:///x]', target: 'qq:10003' })).status, 200);
  assert.equal(calls.at(-1)!.params.user_id, 10001);
  assert.equal(calls.at(-1)!.params.message[0].type, 'text');
  assert.equal((await callTool('owner_send', { text: 'ok' })).isError, undefined);
  await admin('/owner-token', { revoke: true });
  assert.equal((await send({ text: 'bad' })).status, 401);
});

test('poke notices are opt-in and only for the bot', async () => {
  const api = base + '/api/' + MCP_TOKEN;
  const since = (await (await fetch(api + '/policy')).json()).latest_seq;
  const poke = { post_type: 'notice', notice_type: 'notify', sub_type: 'poke', group_id: 20001, self_id: 99999, user_id: 10001 };
  sock!.send(JSON.stringify({ ...poke, target_id: 10003 }));
  sock!.send(JSON.stringify({ ...poke, target_id: 99999 }));
  const url = api + '/messages?since=' + since;
  const r = await (await fetch(url + '&include_pokes=1&wait=1')).json();
  assert.equal(r.messages.length, 1);
  assert.equal(r.messages[0].interaction, 'poke');
  assert.equal(r.messages[0].chat, 'group:20001');
  assert.equal((await (await fetch(url)).json()).messages.length, 0);
});

test('WebUI persona survives .env parsing and cannot inject settings', async () => {
  const { parseEnv } = await import('node:util');
  const { personaFrom } = await import('../commands.js');
  const save = (persona: string) => fetch(base + '/api/' + MCP_TOKEN + '/ai-config', {
    method: 'POST', body: JSON.stringify({ provider: 'openai', model: 'test', persona, commands: false })
  });
  const value = '中文 "quoted" #1\nAI_ENABLED=1234\nC:\\test';
  const result = await (await save(value)).json();
  assert.equal(result.ai.persona, value);
  assert.equal(result.ai.commands, false);
  const parsed = parseEnv(fs.readFileSync(envFile, 'utf8'));
  assert.equal(personaFrom(parsed), value);
  assert.notEqual(parsed.AI_ENABLED, '1234');
  assert.equal((await save('x'.repeat(4001))).status, 400);
  assert.equal((await (await save('')).json()).ai.persona, '');
});

test('agent tools share WebUI state without publishing keys, URLs or file paths', async () => {
  const save = (persona: string) => fetch(base + '/api/' + MCP_TOKEN + '/ai-config', {
    method: 'POST', body: JSON.stringify({ provider: 'openai', model: 'test', persona,
      base_url: 'https://private-service.invalid', api_key: 'private-canary-value',
      group_mode: 'keywords', keywords: '问答，机器人', split_size: 70, vision: true })
  });
  const names = ['get_persona', 'get_ai_settings', 'get_reply_policy', 'get_agent_context'];
  const listed = (await rpc('tools/list')).body.result.tools;
  assert.equal((await save('小星\n回复简短')).status, 200);
  for (const name of names) {
    assert.equal(listed.find((t: any) => t.name === name)?.annotations.readOnlyHint, true);
    const r = await callTool(name, {});
    assert.ok(!r.isError);
    assert.doesNotMatch(text(r), /private-canary|private-service|api_key|env_file|token|base_url/i);
  }
  const context = JSON.parse(text(await callTool('get_agent_context', {})));
  assert.equal(context.persona, '小星\n回复简短');
  assert.equal(context.custom, true);
  assert.equal(context.ai.split_size, 70);
  assert.equal(context.ai.vision, true);
  assert.deepEqual(context.reply_policy.keywords, ['问答', '机器人']);
  assert.deepEqual(context.policy.group_whitelist, ['20001']);
  await save('');
  assert.equal(JSON.parse(text(await callTool('get_persona', {}))).custom, false);
});

test('agent_wait takes over, wakes on events, drains replies in order and releases', async () => {
  const { currentListener } = await import('../agent-live.js');
  const { onebot } = await import('../onebot.js');
  const wait = async (args: any) => {
    const r = await callTool('agent_wait', args);
    assert.ok(!r.isError, text(r));
    return JSON.parse(text(r));
  };
  const start = await wait({ wait_seconds: 0 });
  assert.ok(currentListener());
  assert.deepEqual(start.messages, []);
  assert.ok((await callTool('agent_wait', { wait_seconds: 0 })).isError);
  const idle = await wait({ cursor: start.cursor, wait_seconds: 1 });
  assert.deepEqual(idle.messages, []);
  const dm = { post_type: 'message', self_id: 99999, user_id: 10001, message_type: 'private',
    message: [{ type: 'text', data: { text: 'hi' } }] };
  const pending = wait({ cursor: idle.cursor, wait_seconds: 8 });
  const t = Date.now();
  setTimeout(() => sock!.send(JSON.stringify({ ...dm, message_id: 5001 })), 120);
  const first = await pending;
  assert.ok(Date.now() - t < 4000);
  assert.equal(first.messages[0].chat, 'qq:10001');
  const last = onebot.latestSeq();
  const group = { ...dm, message_type: 'group', group_id: 20001 };
  sock!.send(JSON.stringify({ ...group, message_id: 5002 }));
  sock!.send(JSON.stringify({ ...group, message_id: 5003, message: [{ type: 'at', data: { qq: '99999' } }] }));
  sock!.send(JSON.stringify({ ...dm, message_id: 5004, message: [{ type: 'text', data: { text: '/state' } }] }));
  sock!.send(JSON.stringify({ post_type: 'notice', notice_type: 'notify', sub_type: 'poke', group_id: 20001,
    self_id: 99999, user_id: 10001, target_id: 99999 }));
  if (onebot.latestSeq() < last + 4) await onebot.waitFor(e => e._seq >= last + 4, 1000);
  const second = await wait({ cursor: first.cursor, wait_seconds: 0 });
  assert.equal(second.messages.length, 2);
  assert.equal(second.messages[0].message_id, 5003);
  assert.equal(second.messages[1].interaction, 'poke');
  assert.deepEqual((await wait({ cursor: second.cursor, wait_seconds: 0 })).messages, []);
  await wait({ cursor: second.cursor, stop: true });
  assert.equal(currentListener(), undefined);
});

test('local fallback client maintains cursor between separate calls', async () => {
  const { spawn } = await import('node:child_process');
  const run = (args: any) => new Promise<any>((resolve, reject) => {
    const child = spawn(process.execPath, ['scripts/agent-call.mjs', 'agent_wait'], {
      env: { ...process.env, PORT: new URL(base).port, MCP_AUTH_TOKEN: MCP_TOKEN }, windowsHide: true,
    });
    let raw = '';
    child.stdout.on('data', buf => raw += buf);
    child.once('error', reject);
    child.once('close', code => {
      if (code !== 0 || raw.includes(MCP_TOKEN)) return reject(new Error('local client failure'));
      try { resolve(JSON.parse(raw)); } catch (err) { reject(err); }
    });
    child.stdin.end(JSON.stringify(args));
  });
  const init = await run({ wait_seconds: 0 });
  assert.ok(init.cursor);
  const next = await run({ cursor: init.cursor, wait_seconds: 0 });
  assert.deepEqual(next.messages, []);
  assert.ok((await run({ cursor: next.cursor, stop: true })).stopped);
});

let actionId = 60000;
async function incomingAction(value: string, extra: Record<string,any> = {}) {
  const { onebot } = await import('../onebot.js');
  const message_id = ++actionId;
  const ready = onebot.waitFor(m => m.message_id === message_id, 1500);
  sock!.send(JSON.stringify({ post_type:'message', self_id:99999, time:Math.floor(Date.now()/1000),
    message_type:'private', sub_type:'friend', user_id:10001, message_id,
    message:[{type:'text', data:{text:value}}], ...extra }));
  const e = await ready;
  assert.ok(e);
  return e._seq;
}
async function permissions(extra: Record<string,any> = {}) {
  return fetch(base + '/api/' + MCP_TOKEN + '/permissions', { method:'POST', body:JSON.stringify({
    desktop:true, zone_read:true, zone_post:true, zone_visibility:64, poke_send:true, ...extra
  }) });
}
const requestAction = (seq:number, kind:string, value?:string) => callTool('assistant_action', {seq,kind,value});
const notices = () => calls.filter(c=>c.action==='send_msg').map(c=>String(c.params.message[0].data.text));
async function waitResult(phrase: string) {
  for (let i=0; i<80; ++i) {
    if (notices().at(-1)?.includes(phrase)) return;
    await new Promise(r => setTimeout(r,25));
  }
  assert.fail('No result: '+phrase);
}
const code = () => /\/确认 (\d{6})/.exec(notices().at(-1)!)![1];

test('desktop requires genuine private owner request, fixed command, new confirmation and single use', async () => {
  await permissions({desktop:false});
  assert.ok((await requestAction(await incomingAction('test'), 'desktop','Node版本')).isError);
  assert.equal((await permissions({ zone_visibility:1 })).status,400);
  assert.equal((await permissions()).status,200);
  for (const extra of [{message_type:'group',group_id:20001},{user_id:10003},{sub_type:'group'},{time:1}]) {
    assert.ok((await requestAction(await incomingAction('test',extra), 'desktop','Node版本')).isError);
  }
  assert.ok((await requestAction(await incomingAction('test'), 'desktop','Node版本 --extra')).isError);
  const seq=await incomingAction('版本');
  assert.ok(JSON.parse(text(await requestAction(seq,'desktop','Node版本'))).pending);
  const token=code(), initial=notices().length;
  await incomingAction('/确认 '+token,{message_type:'group',group_id:20001});
  await incomingAction('/确认 '+token,{user_id:10003});
  await incomingAction('/确认 000000');
  assert.equal(notices().length,initial);
  await incomingAction('/确认 '+token);
  await waitResult('Node.js '+process.version);
  await incomingAction('/确认 '+token);
  assert.equal(notices().length,initial+1);
  assert.ok((await requestAction(seq,'desktop','Node版本')).isError);
});

test('Qzone feed returns bounded text and posting requires matching approval, scope and current permission', async () => {
  const feed=await requestAction(await incomingAction('动态'),'feed');
  assert.equal(JSON.parse(text(feed)).summary,'1. 晚霞\n2. 云');
  const group={message_type:'group',group_id:20001};
  assert.ok((await requestAction(await incomingAction('动态',group),'feed')).isError);
  assert.ok((await requestAction(await incomingAction('发布',group),'post','内容')).isError);
  const posts=()=>calls.filter(c=>c.action==='send_qzone_msg');
  await requestAction(await incomingAction('发布'),'post','取消这条');
  await incomingAction('/取消 '+code());
  await waitResult('已取消');
  await requestAction(await incomingAction('发布'),'post','禁止发送');
  const old=code();
  await permissions({zone_post:false});
  await incomingAction('/确认 '+old);
  assert.equal(posts().length,0);
  await permissions({zone_visibility:4});
  const r=await requestAction(await incomingAction('发布'),'post','今天很好');
  assert.ok(!r.isError);
  assert.match(notices().at(-1)!,/好友可见.*今天很好/s);
  assert.equal(posts().length,0);
  await incomingAction('/确认 '+code());
  await waitResult('已接受发布请求');
  assert.deepEqual(posts().map(c=>c.params),[{content:'今天很好',ugc_right:4}]);
});

test('active poke targets event sender, with cooldown and explicit opt-out', async () => {
  const group={message_type:'group',group_id:20001};
  const seq=await incomingAction('戳',group);
  const r=await callTool('assistant_action',{ seq,kind:'poke',user_id:10003,group_id:20009 });
  assert.ok(!r.isError,text(r));
  assert.deepEqual(calls.at(-1),{action:'group_poke',params:{user_id:10001,group_id:20001}});
  assert.ok((await requestAction(await incomingAction('戳',group),'poke')).isError);
  assert.ok(!(await requestAction(await incomingAction('戳'),'poke')).isError);
  assert.equal(calls.at(-1)!.action,'friend_poke');
  await permissions({poke_send:false});
  assert.ok((await requestAction(await incomingAction('戳',{user_id:10003}),'poke')).isError);
});

test('expired desktop approvals never execute and scoped clients cannot manage permissions', async () => {
  const agent = await (await fetch(base + '/api/' + MCP_TOKEN + '/owner-token', { method:'POST',body:'{}' })).json();
  const bad = await fetch(base + '/api/permissions', { method:'POST',headers:{authorization:'Bearer '+agent.token},body:'{}' });
  assert.equal(bad.status,401);
  await permissions();
  await requestAction(await incomingAction('状态'),'desktop','系统状态');
  const next=code();
  const real=Date.now;
  try {
    Date.now=()=>real()+61000;
    await incomingAction('/确认 '+next);
    await waitResult('授权已过期');
  } finally { Date.now=real; }
});

test('behavior switches filter live tool calls and reject unknown entries', async () => {
  const url = base + '/api/' + MCP_TOKEN + '/behaviors';
  const update = (blocked:string[]) => fetch(url,{method:'POST',body:JSON.stringify({blocked})});
  const ids = ['ai:群聊','tool:send_text','tool:get_msg'];
  try {
    assert.equal((await update(ids)).status,200);
    assert.equal((await update(['tool:unknown'])).status,400);
    const data = await (await fetch(url)).json();
    assert.deepEqual(data.items.filter((i:any)=>i.blocked).map((i:any)=>i.id).sort(),ids.sort());
    assert.ok((await callTool('send_text',{target:'qq:10001',text:'test'})).isError);
    assert.ok((await callTool('onebot_call',{action:'get_msg',params:{message_id:1}})).isError);
  } finally { await update([]); }
});

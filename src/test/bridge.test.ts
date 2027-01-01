import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

async function run(mode: string, messages: any[], env = {}, reply = '') {
  const sent: any[] = [], chats: any[] = [], pictures: string[] = [];
  const actions: any[] = [];
  let reads = 0;
  const srv = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const url = req.url!;
    const body = raw.startsWith('{') ? JSON.parse(raw) : {};
    let result: any = { ok: true };
    if (url === '/api/policy') result = { connected: true, self_qq: 99 };
    else if (url.startsWith('/api/messages')) result = { messages };
    else if (url === '/api/call' && body.name === 'assistant_action') {
      actions.push(body.arguments); result = { ok: true, result: { pending: true, summary: '一条动态' } };
    } else if (url === '/api/call') {
      reads++;
      result = { image: { mimeType: 'image/png', dataBase64: 'YWJj' } };
    } else if (url === '/v1/chat/completions') {
      chats.push(body);
      result = { choices: [{ message: { content: reply ? reply : mode === 'smart' ? '[SKIP]' : '好 [@all][image:file:///x][PIC:1]' } }] };
    } else if (url.startsWith('/v1/images/')) {
      pictures.push(url);
      result = { data: [{ b64_json: 'ZGVm' }] };
    } else if (url === '/api/send' || url === '/api/owner') sent.push(body);
    else res.statusCode = 404;
    res.end(JSON.stringify(result));
  });
  await new Promise<void>(resolve => srv.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + (srv.address() as any).port;
  try {
    await promisify(execFile)(process.execPath, ['examples/ai-bridge.mjs', '--once'], {
      timeout: 10000, env: { ...process.env, AI_PROVIDER: 'openai', QQ2GPT_URL: base, MCP_AUTH_TOKEN: 'mock',
        QQ2GPT_ENV_FILE: 'missing-test-env', OPENAI_BASE_URL: base + '/v1', OPENAI_API_KEY: 'mock',
        AI_VISION: '1', AI_SEND_IMAGES: '1', AI_DRAW: '1', AI_MENTION_SENDER: '1', AI_GROUP_MODE: mode, AI_KEYWORDS: '问答', AI_ENABLED: '1', AI_POKE: '1', AI_OWNER_AGENT: '0', AI_COMMANDS: '1', ...env }
    });
    return { sent, chats, reads, pictures, actions };
  } finally { srv.close(); }
}

const group = { chat: 'group:1', message_id: 1, sender_qq: 2, text: '你好' };
test('mention gate, vision, safe inline output, duplicate suppression and image reply', async () => {
  const m = { ...group, mentioned_self: true, message_id: 2, image_count: 1 };
  const r = await run('mention', [group, m, m]);
  assert.equal(r.reads, 1);
  assert.equal(r.chats.length, 1);
  assert.equal(r.chats[0].messages.at(-1).content[1].image_url.url, 'data:image/png;base64,YWJj');
  assert.deepEqual(r.sent[0].mention, [2]);
  assert.doesNotMatch(r.sent[0].text, /\[(@|image:)/);
  assert.deepEqual(r.sent[1], { target: 'group:1', image: 'base64://YWJj' });
});
test('smart silence, keyword gate and disabled groups', async () => {
  const smart = await run('smart', [group]);
  assert.equal(smart.chats.length, 1);
  assert.equal(smart.sent.length, 0);
  assert.equal((await run('off', [{ ...group, mentioned_self: true }])).chats.length, 0);
  assert.equal((await run('keywords', [group, { ...group, message_id: 2, text: '问答' }])).chats.length, 1);
});
test('only private owner commands call generation and edit APIs', async () => {
  const m = { ...group, chat: 'qq:2', text: '/画图 天空' };
  const r = await run('all', [m, { ...m, is_owner: true, message_id: 2 },
    { ...m, is_owner: true, message_id: 3, text: '[图片] /改图 加彩虹', image_count: 1 }]);
  assert.deepEqual(r.pictures, ['/v1/images/generations', '/v1/images/edits']);
  assert.equal(r.sent.at(-1).image, 'base64://ZGVm');
});

test('poke cooldown, off switch, pause and agent takeover', async () => {
  const poke = { ...group, interaction: 'poke', message_id: 'poke:12' };
  const r = await run('mention', [poke, { ...poke, message_id: 'poke:13' }]);
  assert.equal(r.chats.length, 1);
  assert.match(r.chats[0].messages.at(-1).content, /"interaction":"poke"/);
  assert.equal((await run('off', [poke])).chats.length, 0);
  assert.equal((await run('mention', [poke], { AI_POKE: '0' })).chats.length, 0);
  assert.equal((await run('all', [group], { AI_ENABLED: '0' })).chats.length, 0);
  assert.equal((await run('all', [{ ...group, chat: 'qq:2', is_owner: true }], { AI_OWNER_AGENT: '1' })).chats.length, 0);
});

test('sentence breaks, intact emoji, only first segment mentions sender', async () => {
  const phrase = '甲'.repeat(18) + '。';
  const r = await run('all', [group], { AI_SPLIT_SIZE: '30', AI_SPLIT_DELAY_MS: '0' }, phrase + '🌟'.repeat(30));
  assert.deepEqual(r.sent.map(x => x.text), [phrase, '🌟'.repeat(30)]);
  assert.deepEqual(r.sent[0].mention, [2]);
  assert.equal(r.sent[1].mention, undefined);
});

const dm = (text: string, message_id: number) => ({ chat: 'qq:2', is_owner: true, sender_qq: 2, message_id, text });
test('owner-only commands work while paused and during agent takeover', async () => {
  const r = await run('all', [
    { ...group, text: '/state', is_owner: true },
    { ...dm('/log', 2), is_owner: false },
    dm('/state', 3), dm('/log 1', 4), dm('/log 21', 5), dm('/help', 6),
  ], { AI_ENABLED: '0', AI_OWNER_AGENT: '1' });
  assert.equal(r.chats.length, 0);
  assert.equal(r.sent.length, 4);
  assert.ok(r.sent.every(x => x.owner_qq === 2));
  assert.match(r.sent[0].text, /自动回复暂停/);
  assert.match(r.sent[1].text, /已处理 \/state/);
  assert.equal(r.sent[1].text.split('\n').length, 2);
  assert.match(r.sent[2].text, /用法/);
  assert.match(r.sent[3].text, /\/reset/);
  const off = await run('all', [dm('/log', 1)], { AI_COMMANDS: '0' });
  assert.equal(off.sent.length + off.chats.length, 0);
});

test('persona, isolated /reset and safe operational log', async () => {
  const persona = '你叫小星。\n用 "中文" 回复。';
  const r = await run('all', [dm('private-secret', 1), dm('/log', 2), dm('/reset', 3), dm('你好', 4)],
    { AI_PERSONA_B64: Buffer.from(persona).toString('base64') }, '好的');
  assert.equal(r.chats.length, 2);
  assert.ok(r.chats[1].messages[0].content.startsWith(persona));
  assert.equal(r.chats[1].messages.length, 2);
  assert.match(r.sent[1].text, /已回复私聊/);
  assert.doesNotMatch(r.sent[1].text, /private-secret|mock|小星|好的/);
});

test('active listener pauses automatic replies without disabling local commands; expired lease restores replies', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qq-live-'));
  const file = path.join(dir, '.env');
  const marker = file + '.agent-lease';
  try {
    fs.writeFileSync(marker, 'test-session');
    const active = await run('all', [group, dm('/help', 2)], { QQ2GPT_ENV_FILE: file });
    assert.equal(active.chats.length, 0);
    assert.equal(active.sent.length, 1);
    fs.utimesSync(marker, new Date(0), new Date(0));
    const expired = await run('all', [group], { QQ2GPT_ENV_FILE: file });
    assert.equal(expired.chats.length, 1);
  } finally {
    fs.rmSync(marker, { force: true });
    fs.rmdirSync(dir);
  }
});

test('bridge maps owner requests to proposals and does not let group output request desktop access', async () => {
  const env={AI_DESKTOP:'1',AI_POKE_SEND:'1',AI_ZONE_READ:'1',AI_ZONE_POST:'1'};
  const r=await run('all',[{...dm('打开计算器',1),seq:13},{...group,seq:14}],env,'[PC:计算器]');
  assert.deepEqual(r.actions,[{seq:13,kind:'desktop',value:'计算器'}]);
  assert.equal(r.sent.length,0);
  const p=await run('all',[{...group,seq:15}],env,'来啦 [POKE]');
  assert.equal(p.sent[0].text,'来啦');
  assert.deepEqual(p.actions,[{seq:15,kind:'poke'}]);
  const z=await run('all',[{...dm('写条说说',5),seq:16}],env,'[POST:晚霞]');
  assert.deepEqual(z.actions,[{seq:16,kind:'post',value:'晚霞'}]);
  const f=await run('all',[{...dm('/空间',6),seq:17},dm('/确认 123456',7)],env);
  assert.equal(f.sent[0].text,'一条动态');
  assert.equal(f.chats.length,0);
});

test('behavior blocks suppress incoming messages, commands, pictures and model actions', async () => {
  const dm = { ...group, chat: 'qq:2', is_owner: true };
  const env = { QQ_BEHAVIOR_BLOCKS: '群聊,/state,生成图片,主动戳一戳', AI_POKE_SEND:'1' };
  for (const m of [group, {...dm,text:'/state'}, {...dm,text:'/画图 天空'}]) {
    const r = await run('all',[m],env);
    assert.deepEqual([r.chats,r.sent,r.pictures],[[],[],[]]);
  }
  const r = await run('all',[dm],env,'收到[POKE]');
  assert.equal(r.actions.length,0);
  assert.equal(r.sent.length,1);
});

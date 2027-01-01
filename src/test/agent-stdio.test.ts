import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { updateEnvFile } from '../env-file.js';

test('one STDIO process refreshes WebUI persona, policy and group rules between calls', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qq2gpt-stdio-'));
  const file = path.join(dir, '.env');
  const save = (persona: string, mode: string, group: string) => updateEnvFile(file, {
    AI_PERSONA_B64: Buffer.from(persona).toString('base64'), AI_GROUP_MODE: mode,
    QQ_GROUP_WHITELIST: group, OPENAI_API_KEY: 'secret-canary',
    ONEBOT_WS_URL: 'ws://127.0.0.1:1', QQ_READ_ONLY: '1'
  });
  const client = new Client({ name: 'test', version: '1' });
  const read = async () => {
    const r = await client.callTool({ name: 'get_agent_context', arguments: {} });
    assert.ok(!r.isError);
    const raw = (r.content as { text: string }[])[0].text;
    assert.ok(!raw.includes('secret-canary'));
    return JSON.parse(raw);
  };
  try {
    save('星星', 'mention', '20001');
    await client.connect(new StdioClientTransport({ command: process.execPath,
      args: ['--env-file-if-exists=' + file, path.resolve('dist/index.js')] }));
    const before = await read();
    assert.equal(before.persona, '星星');
    assert.deepEqual(before.policy.group_whitelist, ['20001']);
    save('月亮', 'smart', '20002');
    const after = await read();
    assert.equal(after.persona, '月亮');
    assert.equal(after.reply_policy.group_mode, 'smart');
    assert.deepEqual(after.policy.group_whitelist, ['20002']);
    save('', 'off', '');
    const cleared = await read();
    assert.equal(cleared.custom, false);
    assert.deepEqual(cleared.policy.group_whitelist, []);
  } finally {
    await client.close();
    fs.rmSync(file, { force: true });
    fs.rmdirSync(dir);
  }
});

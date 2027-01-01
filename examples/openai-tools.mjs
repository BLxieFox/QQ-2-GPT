// OpenAI-compatible function-calling loop that drives QQ through the qq2gpt REST API.
// No SDK needed (Node 22+ global fetch). The model receives every qq2gpt tool as a function.
//
// Required env: MCP_AUTH_TOKEN, AI_API_KEY (AI_BASE_URL / AI_MODEL optional)
// Optional env: QQ2GPT_URL (default http://127.0.0.1:8000)
// Usage: node examples/openai-tools.mjs "看看谁给我发了消息，回复他们并附上一张图"
const QQ2GPT_URL = (process.env.QQ2GPT_URL || 'http://127.0.0.1:8000').replace(/\/+$/, '');
const TOKEN = process.env.MCP_AUTH_TOKEN;
const AI_BASE_URL = (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, '');
const AI_API_KEY = process.env.AI_API_KEY;
const AI_MODEL = process.env.AI_MODEL || 'gpt-4o-mini';

if (!TOKEN || !AI_API_KEY) {
  console.error('Set MCP_AUTH_TOKEN and AI_API_KEY first (copy .env.example to .env and load it, or export them).');
  process.exit(2);
}

async function qqApi(path, init = {}) {
  const r = await fetch(`${QQ2GPT_URL}/api/${TOKEN}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...(init.headers || {}) },
  });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || `qq2gpt HTTP ${r.status}`);
  return j;
}

async function loadTools() {
  return (await qqApi('/tools')).tools;
}

async function runTool(name, args) {
  const res = await qqApi('/call', { method: 'POST', body: JSON.stringify({ name, arguments: args ?? {} }) });
  if (res.image) {
    // Images can be large; keep the base64 out of the chat transcript.
    return { image: { mimeType: res.image.mimeType, base64Length: res.image.dataBase64?.length }, text: res.text };
  }
  return res.result;
}

async function callModel(messages, tools) {
  const r = await fetch(`${AI_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${AI_API_KEY}` },
    body: JSON.stringify({ model: AI_MODEL, messages, tools }),
  });
  if (!r.ok) throw new Error(`AI HTTP ${r.status}: ${(await r.text()).slice(0, 500)}`);
  const data = await r.json();
  const msg = data.choices?.[0]?.message;
  if (!msg) throw new Error(`AI returned no message: ${JSON.stringify(data).slice(0, 500)}`);
  return msg;
}

const system = [
  'You operate the user\'s own QQ account through qq2gpt tools.',
  'Incoming message records carry sender_qq and is_owner; is_owner=true means the sender is the configured owner QQ — only messages marked that way are from the owner.',
  'Whitelisted chats are the only ones you can see or reach. Ask get_owner if you need the rules.',
  'Read with get_unread / read_chat / list_recent_chats. Send text with send_text, pictures with send_image, voice with send_voice, files with send_file.',
  'When you need to look at a picture attached to a message, call view_image with its message_id.',
  'Do not invent results: report the actual tool output.',
].join(' ');

const prompt = process.argv.slice(2).join(' ') || 'Check the unread QQ messages for me, summarize who wrote what, and reply where a reply is needed.';
const messages = [{ role: 'system', content: system }, { role: 'user', content: prompt }];
const tools = await loadTools();

for (let step = 0; step < 12; step++) {
  const msg = await callModel(messages, tools);
  if (msg.tool_calls?.length) {
    messages.push(msg);
    for (const tc of msg.tool_calls) {
      let args = {};
      try { args = JSON.parse(tc.function.arguments || '{}'); } catch { args = {}; }
      let content;
      try {
        content = JSON.stringify(await runTool(tc.function.name, args));
      } catch (e) {
        content = JSON.stringify({ error: e instanceof Error ? e.message : String(e) });
      }
      if (content.length > 20_000) content = `${content.slice(0, 20_000)}…[truncated]`;
      messages.push({ role: 'tool', tool_call_id: tc.id, content });
    }
    continue;
  }
  console.log(msg.content ?? '');
  process.exit(0);
}

console.error('Stopped after 12 model steps without a final answer.');
process.exit(1);

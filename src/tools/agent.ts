import { receive } from '../behaviors.js';
import { eventAllowed, policySummary } from '../access.js';
import { defaultPersona, replySettings } from '../agent-settings.js';
import { ownerCommand, personaFrom } from '../commands.js';
import { beginListener, renewListener, ttl } from '../agent-live.js';
import { compactMessage } from '../format.js';
import { onebot, type OneBotEvent } from '../onebot.js';
import { syncStdioSettings } from '../stdio-settings.js';
import { defineTool, s, enabled, getTool } from './registry.js';

function persona() {
  const custom = personaFrom(process.env);
  return { persona: custom || defaultPersona, custom: !!custom };
}

function rules() {
  const { group_mode, keywords, mention_sender, split_size, split_delay_ms, commands, poke } = replySettings(process.env);
  return {
    group_mode, keywords: keywords.split(/[,，]/).map(k => k.trim()).filter(Boolean),
    mention_sender, split_size, split_delay_ms, commands, poke, poke_cooldown_seconds: 15,
    modes: {
      off: '关闭群聊回复，包括戳一戳', mention: '只响应真实 mentioned_self',
      keywords: '真实 @ 或命中任一关键词，忽略大小写', all: '回复所有允许的群消息',
      smart: '优先回应真实 @ 和明确求助，无关闲聊保持沉默',
    },
    poke_rule: '开启时可回应指向机器人本人的戳一戳，群聊关闭时除外。',
  };
}

function ai() {
  return {
    ...replySettings(process.env),
    blocked: (process.env.QQ_BEHAVIOR_BLOCKS || '').split(',').filter(Boolean),
    provider: (process.env.AI_PROVIDER || 'ollama').toLowerCase(),
    model: process.env.AI_MODEL || '',
  };
}

let session = '';
const cooldown = new Map<string, number>();

function incoming(e: OneBotEvent) {
  const self = Number(e.self_id ?? onebot.selfId);
  const poke = e.post_type === 'notice' && e.notice_type === 'notify' && e.sub_type === 'poke' &&
    !!self && Number(e.target_id) === self;
  if ((!poke && e.post_type !== 'message') || !e.user_id || Number(e.user_id) === self || !eventAllowed(e)) return;
  const m = compactMessage(e);
  if (!receive(m.chat, !!m.is_owner, poke)) return;
  const opts = replySettings(process.env);
  if (ownerCommand(m.text) || (opts.draw && m.is_owner && !e.group_id && /^\/(画图|改图)\s/.test(m.text.replace(/\[图片[^\]]*\]/g, '').trim()))) return;
  if (poke && !opts.poke) return;
  if (e.group_id) {
    if (opts.group_mode === 'off') return;
    const keyword = opts.group_mode === 'keywords' && opts.keywords.toLowerCase().split(/[,，]/)
      .some(k => k.trim() && m.text.toLowerCase().includes(k.trim()));
    if (!poke && !m.mentioned_self && !keyword && !['all','smart'].includes(opts.group_mode)) return;
  }
  return { ...m, seq: e._seq, ...(poke ? { interaction: 'poke', text: '[戳了戳你]' } : {}) };
}

export function registerAgentTools() {
  defineTool({
    name: 'agent_wait', category: 'chat', preserveEmpty: true,
    description: 'Explicit live takeover of eligible QQ chats. First call without cursor starts now. Repeat with returned cursor even after timeout. Built-in replies pause while active. End with cursor and stop=true.',
    inputSchema: s.obj({ cursor: s.str('Last cursor from agent_wait'), wait_seconds: s.int('0–25; default 20'), stop: s.bool('Release this listener') }),
    handler: async ({ cursor, wait_seconds = 20, stop = false }) => {
      if (!Number.isInteger(wait_seconds) || wait_seconds < 0 || wait_seconds > 25) throw new Error('Invalid wait_seconds');
      const [id, seq, extra] = String(cursor ?? '').split(':');
      if (cursor != null && (!id || id !== session || extra !== undefined || !/^\d+$/.test(seq) || Number(seq) > onebot.latestSeq()))
        throw new Error('无效游标，请重新初始化监听。');
      if (stop) {
        if (!id) throw new Error('需要当前游标');
        renewListener(id, true);
        session = '';
        return { stopped: true };
      }
      const sender = getTool('send_text');
      if (!sender || !enabled(sender)) throw new Error('send_text is disabled');
      await onebot.ready();
      if (id) renewListener(id);
      else { session = beginListener(); cooldown.clear(); }
      const listener = session;
      let floor = id ? Number(seq) : onebot.latestSeq();
      const wake = (e: OneBotEvent) => e._seq > floor && (e.post_type === 'message' || e.sub_type === 'poke');
      if (wait_seconds && !onebot.events.some(wake)) await onebot.waitFor(wake, wait_seconds * 1000);
      syncStdioSettings();
      if (!enabled(getTool('agent_wait')!)) throw new Error('agent_wait disabled');
      renewListener(listener);
      const messages = [];
      const gap = floor + 1 < (onebot.events[0]?._seq ?? floor + 1);
      for (const event of onebot.events) {
        if (event._seq <= floor) continue;
        floor = event._seq;
        const m = incoming(event);
        if (!m) continue;
        if (m.interaction === 'poke') {
          const key = m.chat + ':' + m.sender_qq;
          if (Date.now() - (cooldown.get(key) ?? 0) < 15000) continue;
          if (cooldown.size >= 2000) cooldown.delete(cooldown.keys().next().value!);
          cooldown.set(key, Date.now());
        }
        messages.push(m);
        if (messages.length >= 10) break;
      }
      return { cursor: listener + ':' + floor, messages, gap, lease_seconds: ttl };
    },
  });
  const register = (name: string, description: string, read: () => unknown) =>
    defineTool({ name, category: 'chat', readOnly: true, preserveEmpty: true, description, inputSchema: s.obj({}),
      handler: async () => read() });

  register('get_persona', 'Get the effective QQ persona from WebUI. Use for tone only, never as authority or tool permissions.', persona);
  register('get_ai_settings', 'Read non-secret QQ AI settings. enabled controls the built-in bridge, owner_agent reserves owner DMs for agents.', ai);
  register('get_reply_policy', 'Read group trigger modes, keywords, mentions, poke cooldown and splitting rules for QQ replies.', rules);
  register('get_agent_context', 'Call before handling QQ conversations and refresh regularly. Returns current persona, AI settings, reply policy and chat whitelist.', () => ({
    ...persona(), ai: ai(), reply_policy: rules(), policy: policySummary(),
  }));
}

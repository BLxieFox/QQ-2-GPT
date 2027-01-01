import { policySummary } from '../access.js';
import { defaultPersona, replySettings } from '../agent-settings.js';
import { personaFrom } from '../commands.js';
import { defineTool, s } from './registry.js';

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
    provider: (process.env.AI_PROVIDER || 'ollama').toLowerCase(),
    model: process.env.AI_MODEL || '',
  };
}

export function registerAgentTools() {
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

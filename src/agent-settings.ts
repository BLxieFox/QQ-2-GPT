import { replyOptions } from './replies.js';

export const defaultPersona = '你是 QQ 聊天助手，用简体中文简短自然地回复。';

// Only these fields can be published to agents. Never spread the WebUI settings.
export function replySettings(env: NodeJS.ProcessEnv) {
  return {
    ...replyOptions(env),
    desktop: env.AI_DESKTOP === '1',
    poke_send: env.AI_POKE_SEND === '1',
    zone_read: env.AI_ZONE_READ === '1',
    zone_post: env.AI_ZONE_POST === '1',
    zone_visibility: env.AI_ZONE_VISIBILITY === '4' ? 4 : 64,
    commands: env.AI_COMMANDS !== '0',
    enabled: env.AI_ENABLED !== '0',
    owner_agent: env.AI_OWNER_AGENT === '1',
    poke: env.AI_POKE !== '0',
    group_mode: env.AI_GROUP_MODE || 'mention',
    keywords: env.AI_KEYWORDS || '',
    mention_sender: env.AI_MENTION_SENDER === '1',
    send_images: env.AI_SEND_IMAGES === '1',
    image_model: env.AI_IMAGE_MODEL || 'gpt-image-2.5-sunburst',
    draw: env.AI_DRAW === '1',
    vision: /^(1|true|yes)$/i.test(env.AI_VISION || ''),
    think: /^(1|true|yes)$/i.test(env.AI_THINK || ''),
    timeout_ms: Number(env.AI_TIMEOUT_MS || 120000) || 120000,
  };
}

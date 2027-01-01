// .env stays single-line even when a persona contains quotes, newlines or #.
export function personaFrom(env: NodeJS.ProcessEnv): string {
  return env.AI_PERSONA_B64 === undefined ? env.AI_SYSTEM_PROMPT || ''
    : Buffer.from(env.AI_PERSONA_B64, 'base64').toString('utf8');
}

export function ownerCommand(text: string) {
  const match = /^\/(state|log|help|reset|电脑|确认|取消|空间|发说说|戳我)(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return match ? { name: match[1].toLowerCase(), arg: match[2] || '' } : undefined;
}

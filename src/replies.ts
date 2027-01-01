export function replyOptions(env: NodeJS.ProcessEnv) {
  const size = Number(env.AI_SPLIT_SIZE);
  const delay = Number(env.AI_SPLIT_DELAY_MS);
  return {
    split_size: Number.isInteger(size) && size >= 30 && size <= 1200 ? size : 180,
    split_delay_ms: Number.isInteger(delay) && delay >= 0 && delay <= 3000 ? delay : 450,
  };
}

/** Keep QQ faces and emoji together, preferring paragraph and sentence boundaries. */
export function splitReply(text: string, size: number): string[] {
  const tokens = text.match(/\[face:\d{1,8}\]|[\s\S]/gu) ?? [];
  const parts: string[] = [];
  for (let start = 0; start < tokens.length;) {
    let end = Math.min(start + size, tokens.length);
    if (end < tokens.length) {
      for (const boundary of [/[\n。！？!?]/, /[\s，、,；;：.]/]) {
        let i = end;
        while (i > start + size * 0.45 && !boundary.test(tokens[i - 1])) i--;
        if (i > start + size * 0.45) { end = i; break; }
      }
    }
    const part = tokens.slice(start, end).join('').trim();
    if (part) parts.push(part);
    start = end;
  }
  return parts;
}

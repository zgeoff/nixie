import type { ModelMessage } from '../types.ts';

// A token is about 4 characters of text.
const CHARS_PER_TOKEN = 4;

// The newest messages that fit the budget, so a compaction asked for by an overflow can itself be
// read. A message larger than a quarter of the budget keeps only its start, and the oldest
// messages go first. The kept part opens on a user message, since a result needs its call.
export function buildFittedMessages(
  messages: readonly ModelMessage[],
  budgetTokens: number,
): ModelMessage[] {
  const maxChars = Math.floor(budgetTokens / 4) * CHARS_PER_TOKEN;
  const clipped = messages.map((message) => clipMessage(message, maxChars));
  const kept: ModelMessage[] = [];
  let usedTokens = 0;

  for (const message of clipped.toReversed()) {
    const tokens = Math.ceil(countChars(message) / CHARS_PER_TOKEN);

    if (usedTokens + tokens > budgetTokens) {
      break;
    }

    usedTokens += tokens;

    kept.unshift(message);
  }

  const start = kept.findIndex((message) => message.role === 'user');

  return start === -1 ? [] : kept.slice(start);
}

function clipMessage(message: ModelMessage, maxChars: number): ModelMessage {
  if (message.role === 'assistant') {
    return {
      ...message,
      content: message.content.map((block) =>
        block.type === 'text' ? { ...block, text: clipText(block.text, maxChars) } : block,
      ),
    };
  }

  return { ...message, text: clipText(message.text, maxChars) };
}

function clipText(text: string, maxChars: number): string {
  if (text.length <= maxChars) {
    return text;
  }

  return `${text.slice(0, maxChars)}\n(Cut here: ${text.length - maxChars} more characters were too long to send.)`;
}

function countChars(message: ModelMessage): number {
  if (message.role !== 'assistant') {
    return message.text.length;
  }

  return message.content.reduce(
    (total, block) =>
      total + (block.type === 'call' ? JSON.stringify(block.input).length : block.text.length),
    0,
  );
}

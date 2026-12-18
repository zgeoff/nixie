import type { ModelMessage } from '../../types.ts';
import { isSummaryText } from '../render/frame-system-message.ts';

// A token is about 4 characters of text.
const CHARS_PER_TOKEN = 4;

// The previous summary, whole, then the newest messages that fit the budget, so a compaction asked
// for by an overflow can itself be read and never loses the history the summary holds. A message
// larger than a quarter of the budget keeps only its start, and the oldest go first.
export function buildFittedMessages(
  messages: readonly ModelMessage[],
  budgetTokens: number,
): ModelMessage[] {
  const [first] = messages;
  const summary = first?.role === 'user' && isSummaryText(first.text) ? first : null;
  const rest = summary === null ? messages : messages.slice(1);
  const maxChars = Math.floor(budgetTokens / 4) * CHARS_PER_TOKEN;
  const clipped = rest.map((message) => clipMessage(message, maxChars));
  const kept: ModelMessage[] = [];
  let usedTokens = summary === null ? 0 : Math.ceil(countChars(summary) / CHARS_PER_TOKEN);

  for (const message of clipped.toReversed()) {
    const tokens = Math.ceil(countChars(message) / CHARS_PER_TOKEN);

    if (usedTokens + tokens > budgetTokens) {
      break;
    }

    usedTokens += tokens;

    kept.unshift(message);
  }

  // The kept part opens on a user message, since a result needs its call.
  const start = kept.findIndex((message) => message.role === 'user');
  const fitted = start === -1 ? [] : kept.slice(start);

  return summary === null ? fitted : [summary, ...fitted];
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

// What a picture of v1's largest size, 1568 pixels on its long side, costs at most.
const PICTURE_TOKENS = 1600;

function countChars(message: ModelMessage): number {
  if (message.role !== 'assistant') {
    const pictures = message.pictures ?? [];

    return message.text.length + pictures.length * PICTURE_TOKENS * CHARS_PER_TOKEN;
  }

  return message.content.reduce(
    (total, block) =>
      total + (block.type === 'call' ? JSON.stringify(block.input).length : block.text.length),
    0,
  );
}

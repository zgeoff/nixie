import { countTextTokens } from '@heynixie/compaction';
import type { InputBlock, InputMessage } from '@heynixie/wire/loop';

type ResultMessage = Extract<InputMessage, { role: 'result' }>;

export interface ResultCap {
  // the most tokens one text block of a result keeps
  readonly tokens: number;

  // the event that holds the whole result, or null when none holds it where the model can read it
  readonly eventID: number | null;
}

// Cuts each text block of a result that passes the cap down to its head, and adds a note outside
// the block that says how much is left out and where the whole result is. An image block stays as
// it is. A result at the cap or under it is returned as it came.
export function buildCappedResult(message: ResultMessage, cap: ResultCap): ResultMessage {
  if (!message.content.some((block) => isOverCap(block, cap))) {
    return message;
  }

  return { ...message, content: message.content.flatMap((block) => cutBlock(block, cap)) };
}

function isOverCap(block: InputBlock, cap: ResultCap): boolean {
  return block.type === 'text' && countTextTokens(block.text) > cap.tokens;
}

// the characters of one token, as countTextTokens counts them
const charsPerToken = 4;

// A fenced block ends with its closing tag on a line of its own, which the cut keeps, so cut text
// never reads as outside the fence.
const closingTagPattern = /\n<\/[\w-]+ fence="[^"]*">$/u;

function cutBlock(block: InputBlock, cap: ResultCap): InputBlock[] {
  if (block.type !== 'text' || !isOverCap(block, cap)) {
    return [block];
  }

  const closing = closingTagPattern.exec(block.text)?.[0] ?? '';
  const body = closing === '' ? block.text : block.text.slice(0, -closing.length);
  const head = body.slice(0, cap.tokens * charsPerToken);
  const left = countTextTokens(body) - cap.tokens;

  return [
    { type: 'text', text: `${head}${closing}` },
    { type: 'text', text: renderNote(left, cap) },
  ];
}

function renderNote(left: number, cap: ResultCap): string {
  const cut = `[nixie cut the rest of this result: about ${String(left)} tokens left out.`;

  return cap.eventID === null
    ? `${cut}]`
    : `${cut} Event #${String(cap.eventID)} in the event log holds the whole result.]`;
}

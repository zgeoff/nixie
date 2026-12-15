import type { InputBlock, InputMessage } from '@heynixie/wire/loop';

type ResultMessage = Extract<InputMessage, { role: 'result' }>;

export interface ResultCap {
  // the most tokens the text blocks of a result keep, all together
  readonly tokens: number;

  // the event that holds the whole result, or null when none holds it where the model can read it
  readonly eventID: number | null;
}

// the characters of one token, as countTextTokens counts them
const charsPerToken = 4;

// Keeps the head of the result's text, up to the cap for all its text blocks together, and adds a
// note after the cut that says how much is left out and where the whole result is. A later text
// block goes with the cut, and an image block stays. A result under the cap comes back as it came.
export function buildCappedResult(message: ResultMessage, cap: ResultCap): ResultMessage {
  const budget = cap.tokens * charsPerToken;
  const total = message.content.reduce((sum, block) => sum + countChars(block), 0);

  if (total <= budget) {
    return message;
  }

  const content: InputBlock[] = [];
  const left = { chars: 0, noteAt: -1 };
  let remaining = budget;

  for (const block of message.content) {
    if (block.type !== 'text') {
      content.push(block);
      continue;
    }

    if (block.text.length <= remaining) {
      content.push(block);

      remaining -= block.text.length;
      continue;
    }

    const kept = cutText(block.text, remaining);

    left.chars += block.text.length - kept.length;
    remaining = 0;

    if (kept !== '') {
      content.push({ type: 'text', text: kept });
    }

    if (left.noteAt === -1) {
      left.noteAt = content.length;
    }
  }

  content.splice(left.noteAt, 0, { type: 'text', text: renderNote(left.chars, cap) });

  return { ...message, content };
}

function countChars(block: InputBlock): number {
  return block.type === 'text' ? block.text.length : 0;
}

// A fenced block ends with its closing tag on a line of its own, which the cut keeps.
const closingTagPattern = /\n<\/[\w-]+ fence="[^"]*">$/u;

// the head of the text that fits `chars`, with the closing tag of a fenced block when one fits
function cutText(text: string, chars: number): string {
  const closing = closingTagPattern.exec(text)?.[0] ?? '';
  const body = closing === '' ? text : text.slice(0, -closing.length);

  if (closing !== '' && chars > closing.length) {
    return `${body.slice(0, chars - closing.length)}${closing}`;
  }

  return body.slice(0, chars);
}

function renderNote(chars: number, cap: ResultCap): string {
  const cut = `[nixie cut the rest of this result: about ${String(Math.ceil(chars / charsPerToken))} tokens left out.`;

  return cap.eventID === null
    ? `${cut}]`
    : `${cut} Event #${String(cap.eventID)} in the event log holds the whole result.]`;
}

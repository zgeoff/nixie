import { CONTEXT_CHARS, CONTEXT_LINES } from '../constants.ts';
import type { ChatLine } from '../types.ts';
import type { CallLine } from './types.ts';

// What a new session is told, or null when nothing was said yet.
export function pickContext(
  lines: readonly CallLine[],
  chat: readonly ChatLine[],
  ownerName: string,
): string | null {
  const picked = collectLines(lines.filter((line) => !line.isCutShort));
  const recent = collectLines(chat);

  const sections = [
    ...(recent.length === 0
      ? []
      : [`The latest of your chat with ${ownerName}, oldest first:\n${recent.join('\n')}`]),
    ...(picked.length === 0
      ? []
      : [`What was said and done on this call so far, oldest first:\n${picked.join('\n')}`]),
  ];

  return sections.length === 0 ? null : sections.join('\n\n');
}

function collectLines(lines: readonly (CallLine | ChatLine)[]): readonly string[] {
  const picked: string[] = [];
  let left = CONTEXT_CHARS;

  for (const line of lines.slice(-CONTEXT_LINES).toReversed()) {
    const written = JSON.stringify({
      who: line.who,
      text: line.text,
      ...('sentBy' in line ? { sentBy: line.sentBy } : {}),
    });

    if (written.length <= left) {
      picked.unshift(written);

      left -= written.length;
    }
  }

  return picked;
}

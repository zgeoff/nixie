import { CONTEXT_CHARS, CONTEXT_LINES } from '../constants.ts';
import type { ChatLine } from '../types.ts';
import type { CallLine } from './types.ts';

interface PickedContext {
  // What a new session is told, or null when nothing was said yet.
  readonly text: string | null;
  readonly lines: readonly CallLine[];
}

export function pickContext(
  lines: readonly CallLine[],
  chat: readonly ChatLine[],
  ownerName: string,
): PickedContext {
  const picked = collectLines(lines.filter((line) => !line.isCutShort));
  const recent = collectLines(chat);

  const sections = [
    ...(recent.length === 0
      ? []
      : [
          `The latest of your chat with ${ownerName}, oldest first:\n${recent.map((one) => one.text).join('\n')}`,
        ]),
    ...(picked.length === 0
      ? []
      : [
          `What was said and done on this call so far, oldest first:\n${picked.map((one) => one.text).join('\n')}`,
        ]),
  ];

  return {
    text: sections.length === 0 ? null : `Background information only. ${sections.join('\n\n')}`,
    lines: picked.map((one) => one.line),
  };
}

function collectLines<Line extends CallLine | ChatLine>(
  lines: readonly Line[],
): readonly { readonly line: Line; readonly text: string }[] {
  const picked: { readonly line: Line; readonly text: string }[] = [];
  let left = CONTEXT_CHARS;

  for (const line of lines.slice(-CONTEXT_LINES).toReversed()) {
    const written = JSON.stringify({
      who: line.who,
      text: line.text,
      ...('sentBy' in line ? { sentBy: line.sentBy } : {}),
    });

    if (written.length <= left) {
      picked.unshift({ line, text: written });

      left -= written.length;
    }
  }

  return picked;
}

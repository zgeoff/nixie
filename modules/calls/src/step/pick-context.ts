import { CONTEXT_CHARS, CONTEXT_LINES } from '../constants.ts';
import type { CallLine } from './types.ts';

interface PickedContext {
  // What a new session is told, or null when nothing was said yet.
  readonly text: string | null;
  readonly lines: readonly CallLine[];
}

// The last lines of a call for a new speech session, oldest first, as data. It leaves out those that
// were cut short, because nobody knows how much of them was heard. A line that would pass the size
// limit is left out too, and an older one that fits stays.
export function pickContext(lines: readonly CallLine[]): PickedContext {
  const picked: { readonly line: CallLine; readonly text: string }[] = [];
  let left = CONTEXT_CHARS;

  for (const line of lines
    .filter((one) => !one.isCutShort)
    .slice(-CONTEXT_LINES)
    .toReversed()) {
    const written = JSON.stringify({ who: line.who, text: line.text });

    if (written.length <= left) {
      picked.unshift({ line, text: written });

      left -= written.length;
    }
  }

  return {
    text:
      picked.length === 0
        ? null
        : `Background information only. What was said and done on this call so far, oldest first:\n${picked.map((one) => one.text).join('\n')}`,
    lines: picked.map((one) => one.line),
  };
}

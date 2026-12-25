import { CONTEXT_CHARS } from '../constants.ts';
import type { Line } from './read-line-words.ts';

export interface ContextLine extends Line {
  readonly messageID: string;
}

interface PickedContext {
  // What a new session is told, or null when nothing was said yet.
  readonly text: string | null;
  readonly messageIDs: readonly string[];
}

// The last lines of a call for a new speech session, oldest first, as data. A line that would pass the
// size limit is left out, and an older one that fits stays.
export function pickContext(lines: readonly ContextLine[]): PickedContext {
  const picked: { readonly messageID: string; readonly text: string }[] = [];
  let left = CONTEXT_CHARS;

  for (const line of lines.toReversed()) {
    const written = JSON.stringify({ who: line.who, text: line.text });

    if (written.length <= left) {
      picked.unshift({ messageID: line.messageID, text: written });

      left -= written.length;
    }
  }

  return {
    text:
      picked.length === 0
        ? null
        : `Background information only. What was said on this call so far, oldest first:\n${picked.map((line) => line.text).join('\n')}`,
    messageIDs: picked.map((line) => line.messageID),
  };
}

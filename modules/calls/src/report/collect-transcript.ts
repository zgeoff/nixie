import { TRANSCRIPT_CHARS } from '../constants.ts';
import type { ContextLine } from '../step/pick-context.ts';

interface Transcript {
  readonly text: string;

  // The messages it was drawn from.
  readonly messageIDs: readonly string[];
}

// The end of what was said on a call, as one JSON line for each message, oldest first. The line that
// passes the size limit is cut at its start, and none before it is taken.
export function collectTranscript(lines: readonly ContextLine[]): Transcript {
  const written: string[] = [];
  const messageIDs: string[] = [];
  let left = TRANSCRIPT_CHARS;

  for (const line of lines.toReversed()) {
    if (left <= 0) {
      break;
    }

    const whole = JSON.stringify({ who: line.who, text: line.text });
    const text = whole.length <= left ? whole : whole.slice(whole.length - left);

    written.unshift(text);
    messageIDs.unshift(line.messageID);

    left -= text.length;
  }

  return { text: written.join('\n'), messageIDs };
}

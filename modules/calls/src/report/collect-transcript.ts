import { TRANSCRIPT_CHARS } from '../constants.ts';
import type { CallLine } from '../step/types.ts';

interface Transcript {
  readonly text: string;

  // The lines it was drawn from.
  readonly lines: readonly CallLine[];
}

// The end of a call, as one JSON line for each thing that was said or done, oldest first. Of the line
// that passes the size limit, spoken words are cut at their start. Any other is left out, because a cut
// could take off the mark that its words came from outside. None before that line is taken.
export function collectTranscript(lines: readonly CallLine[]): Transcript {
  const written: string[] = [];
  const taken: CallLine[] = [];
  let left = TRANSCRIPT_CHARS;

  for (const line of lines.toReversed()) {
    const who = line.isCutShort ? `${line.who} (interrupted, playback unknown)` : line.who;
    const whole = JSON.stringify({ who, text: line.text });
    const isSpoken = line.who === 'caller' || line.who === 'you';

    if (left <= 0 || (whole.length > left && !isSpoken)) {
      break;
    }

    const text = whole.length <= left ? whole : whole.slice(whole.length - left);

    written.unshift(text);
    taken.unshift(line);

    left -= text.length;
  }

  return { text: written.join('\n'), lines: taken };
}

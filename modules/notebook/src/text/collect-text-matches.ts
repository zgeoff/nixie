import { buildTextWindow } from './build-text-window.ts';

export interface TextMatch {
  // the part that the match starts in, from 1
  readonly part: number;
  readonly text: string;
}

const MAX_MATCHES = 10;

// The first places where a text holds the words, in any case, as plain text. The part of the first
// one is the part that a read gives.
export function collectTextMatches(
  text: string,
  parts: readonly string[],
  find: string,
): readonly TextMatch[] {
  const pattern = new RegExp(RegExp.escape(find), 'giu');

  const ends: number[] = [];
  let total = 0;

  for (const part of parts) {
    total += part.length;

    ends.push(total);
  }

  return [...text.matchAll(pattern)].slice(0, MAX_MATCHES).map((found) => {
    const start = found.index;

    return {
      part: ends.findIndex((end) => start < end) + 1,
      text: buildTextWindow(text, start, start + found[0].length),
    };
  });
}

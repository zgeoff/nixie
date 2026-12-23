import type { CopyMark, PairIssue } from './types.ts';

// Why the keys don't fit the data, or null when they do. Keys fit data that is no newer than them,
// when both stores were on one line of history at the data's position. Older keys would bring back
// what was forgotten since, and another line's keys hold what that line kept or forgot.
export function pickPairIssue(data: CopyMark, keys: CopyMark): PairIssue | null {
  if (keys.logSeq < data.logSeq) {
    return 'keys-older';
  }

  const dataLine = pickLineID(data, data.logSeq);

  return dataLine !== null && dataLine === pickLineID(keys, data.logSeq) ? null : 'other-line';
}

// Two restores with no write between them start at the same position, and the later one is the line
// that the store went on.
function pickLineID(mark: CopyMark, logSeq: number): string | null {
  return mark.lines.findLast((line) => line.fromSeq <= logSeq)?.lineID ?? null;
}

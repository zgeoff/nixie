import type { CopyMark } from '../types.ts';

export type PairIssue = 'apart-older' | 'apart-other-line';

// Why the rows kept apart don't fit the data, or null when they do. They fit data that is no newer
// than them, when both stores were on one line of history at the data's position. Older rows would
// bring back what was forgotten since, and another line's rows hold what that line kept or forgot.
export function pickPairIssue(
  data: Pick<CopyMark, 'seq' | 'lines'>,
  apart: Pick<CopyMark, 'seq' | 'lines'>,
): PairIssue | null {
  if (apart.seq < data.seq) {
    return 'apart-older';
  }

  const dataLine = pickLineID(data, data.seq);

  return dataLine !== null && dataLine === pickLineID(apart, data.seq) ? null : 'apart-other-line';
}

// Two restores with no write between them start at the same position, and the later one is the line
// that the store went on.
function pickLineID(mark: Pick<CopyMark, 'lines'>, seq: number): string | null {
  return mark.lines.findLast((line) => line.fromSeq <= seq)?.lineID ?? null;
}

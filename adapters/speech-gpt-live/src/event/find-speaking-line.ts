import type { SpokenLine } from '../types';

type SpeakingCandidate = Pick<SpokenLine, 'isPlaying' | 'isCutting' | 'isCut' | 'startMs'>;

// The acknowledged line that started last at or before a time, while it plays or waits on its cut. A
// moment after that line ended or was cut belongs to no line, never to the one before it, so the
// transcript and a cut agree on which answer a moment belongs to when two answers overlap.
export function findSpeakingLine<Line extends SpeakingCandidate>(
  lines: readonly Line[],
  atMs: number,
): Line | undefined {
  let found: Line | undefined;
  let foundStartMs = Number.NEGATIVE_INFINITY;

  for (const line of lines) {
    if (line.startMs !== null && atMs >= line.startMs && line.startMs >= foundStartMs) {
      found = line;
      foundStartMs = line.startMs;
    }
  }

  if (found === undefined || found.isCut || !(found.isPlaying || found.isCutting)) {
    return undefined;
  }

  return found;
}

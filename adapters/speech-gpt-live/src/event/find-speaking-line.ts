import type { SpokenLine } from '../types';

type SpeakingCandidate = Pick<SpokenLine, 'isPlaying' | 'isCutting' | 'isCut' | 'startMs'>;

// The line the speech layer speaks at a time on the session's timeline: of the lines that play or
// wait on a cut, the one that started last at or before it. The transcript and a cut both use it, so
// they agree on which answer a moment belongs to when two answers overlap.
export function findSpeakingLine<Line extends SpeakingCandidate>(
  lines: readonly Line[],
  atMs: number,
): Line | undefined {
  let found: Line | undefined;
  let foundStartMs = Number.NEGATIVE_INFINITY;

  for (const line of lines) {
    if (
      (line.isPlaying || line.isCutting) &&
      !line.isCut &&
      line.startMs !== null &&
      atMs >= line.startMs &&
      line.startMs >= foundStartMs
    ) {
      found = line;
      foundStartMs = line.startMs;
    }
  }

  return found;
}

import type { ItemSearch, SearchFallback } from '../types';
import type { MatchScores } from './merge-rankings';

// An item that holds both a keyword score and a similarity matched both ways.
export function buildItemSearch(
  scores: MatchScores | undefined,
  fallback?: SearchFallback,
): ItemSearch | undefined {
  if (scores === undefined) {
    return undefined;
  }

  return {
    mode: pickItemMode(scores),
    ...(fallback === undefined ? {} : { fallback }),
  };
}

function pickItemMode(scores: MatchScores): ItemSearch['mode'] {
  if (scores.score === undefined) {
    return 'vector';
  }

  return scores.similarity === undefined ? 'keyword' : 'hybrid';
}

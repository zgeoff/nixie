import type { SearchFallback, SearchMode, StoreParts } from '../types';
import { buildVectorQuery } from '../utils/build-vector-query';
import { defaultMinSimilarity } from '../utils/default-min-similarity';
import type { RankedMatch } from './merge-rankings';
import { mergeRankings } from './merge-rankings';
import type { VectorRead } from './start-vector-index';

export interface RankQuery {
  readonly query: string;
  readonly limit: number;

  readonly excludedIDs: readonly string[];

  readonly excludedWords?: readonly string[];

  readonly minScore?: number;

  readonly minSimilarity?: number;
}

export interface RankedMatches {
  readonly matches: readonly RankedMatch[];
  readonly searchMode: SearchMode;

  // set when the search fell back to keywords
  readonly fallback?: SearchFallback;
}

type RankedParts = Pick<StoreParts, 'index' | 'vectors'>;

export async function readRankedMatches(
  parts: RankedParts,
  query: RankQuery,
): Promise<RankedMatches> {
  const [keywordMatches, vectorRead] = await Promise.all([
    parts.index.readMatches(query.query, {
      limit: query.limit,
      excludedIDs: query.excludedIDs,
      ...(query.excludedWords === undefined ? {} : { excludedWords: query.excludedWords }),
      ...(query.minScore === undefined ? {} : { minScore: query.minScore }),
    }),
    readVectorRead(parts, query),
  ]);

  const vectorMatches = vectorRead?.kind === 'matches' ? vectorRead.matches : [];

  return {
    matches: mergeRankings(keywordMatches, vectorMatches).slice(0, query.limit),
    searchMode: pickSearchMode(vectorRead),
    ...(vectorRead?.kind === 'fallback' ? { fallback: vectorRead.fallback } : {}),
  };
}

function readVectorRead(parts: RankedParts, query: RankQuery): Promise<VectorRead | null> {
  if (parts.vectors === null) {
    return Promise.resolve(null);
  }

  return parts.vectors.readMatchesOrFallback(
    buildVectorQuery(query.query, query.excludedWords ?? []),
    {
      limit: query.limit,
      minSimilarity: query.minSimilarity ?? defaultMinSimilarity,
      excludedIDs: query.excludedIDs,
    },
  );
}

function pickSearchMode(vectorRead: VectorRead | null): SearchMode {
  if (vectorRead === null) {
    return 'keyword';
  }

  return vectorRead.kind === 'fallback' ? 'keyword-fallback' : 'hybrid';
}

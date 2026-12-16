export interface RankedMatch {
  readonly key: string;
  readonly score?: number;
  readonly similarity?: number;
}

interface ScoredKey {
  readonly key: string;
  readonly score: number;
}

interface SimilarKey {
  readonly key: string;
  readonly similarity: number;
}

// The rank offset from the reciprocal rank fusion paper. Fusion goes by rank, because BM25 scores
// and cosine similarities share no scale.
const fusionK = 60;

export function collectMergedRankings(
  keywordMatches: readonly ScoredKey[],
  vectorMatches: readonly SimilarKey[],
): readonly RankedMatch[] {
  const merged = new Map<string, { match: RankedMatch; fused: number }>();

  for (const [rank, match] of keywordMatches.entries()) {
    merged.set(match.key, {
      match: { key: match.key, score: match.score },
      fused: 1 / (fusionK + rank + 1),
    });
  }

  for (const [rank, match] of vectorMatches.entries()) {
    const entry = merged.get(match.key);

    merged.set(match.key, {
      match: { ...entry?.match, key: match.key, similarity: match.similarity },
      fused: (entry?.fused ?? 0) + 1 / (fusionK + rank + 1),
    });
  }

  return [...merged.values()]
    .toSorted((first, second) => second.fused - first.fused)
    .map((entry) => entry.match);
}

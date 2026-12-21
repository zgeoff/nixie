import type { KeywordIndex } from '../types.ts';

// Scores a key by how many query words its words hold, compared in lower case, with no stemming.
// The store adapter's index ranks by BM25; this one keeps ranks easy to read in a test.
export function buildFakeKeywordIndex(): KeywordIndex {
  const entries = new Map<string, ReadonlySet<string>>();

  return {
    set: (key, words) => {
      entries.set(key, new Set(words.map((word) => word.toLowerCase())));
    },
    remove: (key) => {
      entries.delete(key);
    },
    readMatches: (words, query) => {
      const excluded = new Set((query.excludedWords ?? []).map((word) => word.toLowerCase()));
      const excludedKeys = new Set(query.excludedKeys);

      const kept = words.map((word) => word.toLowerCase()).filter((word) => !excluded.has(word));

      return [...entries]
        .filter(([key]) => !excludedKeys.has(key))
        .filter(([, held]) => query.isEveryWord !== true || kept.every((word) => held.has(word)))
        .map(([key, held]) => ({ key, score: kept.filter((word) => held.has(word)).length }))
        .filter((found) => found.score > 0 && found.score >= (query.minScore ?? 0))
        .toSorted(
          (first, second) => second.score - first.score || first.key.localeCompare(second.key),
        )
        .slice(0, query.limit);
    },
    close: () => {
      entries.clear();
    },
  };
}

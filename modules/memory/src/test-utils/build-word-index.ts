import type { KeywordIndex } from '@heynixie/search';

// Scores a key 5 for each query word it holds, compared in lower case, with no stemming: about what
// BM25 gives one rare word, so a single shared word stays under memory's trigger floor and two clear
// it, unless a test gives the word a score of its own. The store adapter's index ranks by BM25.
const WORD_SCORE = 5;

export function buildWordIndex(wordScores: Readonly<Record<string, number>> = {}): KeywordIndex {
  const entries = new Map<string, ReadonlySet<string>>();

  const scores = new Map(
    Object.entries(wordScores).map(([word, score]) => [word.toLowerCase(), score]),
  );

  return {
    set: (key, words) => {
      entries.set(key, new Set(words.map((word) => word.toLowerCase())));
    },
    remove: (key) => {
      entries.delete(key);
    },
    readMatches: (words, query) => {
      const excludedWords = new Set((query.excludedWords ?? []).map((word) => word.toLowerCase()));
      const excludedKeys = new Set(query.excludedKeys);

      const kept = words
        .map((word) => word.toLowerCase())
        .filter((word) => !excludedWords.has(word));

      return [...entries]
        .filter(([key]) => !excludedKeys.has(key))
        .map(([key, held]) => ({
          key,
          score: kept
            .filter((word) => held.has(word))
            .reduce((total, word) => total + (scores.get(word) ?? WORD_SCORE), 0),
        }))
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

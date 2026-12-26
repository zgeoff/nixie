import { toFoldedText } from './to-folded-text.ts';

// Every word counts, function words too: a part-word scan has no list of words to drop, and
// "book before dawn" must not find "book after dawn". The split comes before the fold, because a
// character such as U+FDFA folds to several words that must match together.
export function parseQueryWords(query: string): string[] {
  return query
    .split(/\s+/u)
    .filter((word) => word.length > 0)
    .map((word) => toFoldedText(word).trim());
}

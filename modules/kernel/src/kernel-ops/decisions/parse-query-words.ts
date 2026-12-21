import { toFoldedText } from './to-folded-text.ts';

// Every word counts, function words too: a part-word scan has no list of words to drop, and
// "book before dawn" must not find "book after dawn".
export function parseQueryWords(query: string): string[] {
  return toFoldedText(query)
    .split(/\s+/u)
    .filter((word) => word.length > 0);
}

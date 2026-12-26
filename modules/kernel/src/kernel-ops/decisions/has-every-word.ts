import { toFoldedText } from './to-folded-text.ts';

// True when each word sits somewhere in the texts, as a whole word or part of one. Each text is
// tested apart, so a word never matches across the join of two texts.
export function hasEveryWord(texts: readonly string[], words: readonly string[]): boolean {
  const folded = texts.map((text) => toFoldedText(text));

  return words.every((word) => folded.some((text) => text.includes(word)));
}

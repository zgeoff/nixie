import type { RememberedMemory } from './types.ts';

// The memories that hold every word typed, best match first. A word counts when a word of the memory,
// or of what the user said, starts with it. A whole word counts for more, and so does a memory that
// opens with the search. Equal ones go by when nixie last used them.
export function rankMemories(
  memories: readonly RememberedMemory[],
  search: string,
): RememberedMemory[] {
  const wanted = splitWords(search);

  if (wanted.length === 0) {
    return [];
  }

  return memories
    .map((memory) => ({ memory, score: scoreMemory(memory, wanted) }))
    .filter((ranked) => ranked.score > 0)
    .toSorted(
      (first, second) =>
        second.score - first.score || second.memory.usedAt.localeCompare(first.memory.usedAt),
    )
    .map((ranked) => ranked.memory);
}

const WORD_BREAK = /[^\p{L}\p{N}.]+/u;
const LAST_DOT = /\.$/u;

function splitWords(text: string): string[] {
  return text
    .toLowerCase()
    .replaceAll("'", '')
    .split(WORD_BREAK)
    .map((word) => word.replace(LAST_DOT, ''))
    .filter((word) => word !== '');
}

function scoreMemory(memory: RememberedMemory, wanted: readonly string[]): number {
  const text = splitWords(memory.text);
  const words = [...text, ...splitWords(memory.quote ?? '')];
  const scores = wanted.map((want) => scoreWord(words, want));

  if (scores.includes(0)) {
    return 0;
  }

  const opening = text.slice(0, wanted.length).join(' ');
  const openingScore = opening.startsWith(wanted.join(' ')) ? 1 : 0;

  return scores.reduce((sum, score) => sum + score, openingScore);
}

function scoreWord(words: readonly string[], want: string): number {
  if (words.includes(want)) {
    return 2;
  }

  return words.some((word) => word.startsWith(want)) ? 1 : 0;
}

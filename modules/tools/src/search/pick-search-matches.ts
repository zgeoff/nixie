import type { SearchableTool } from './types';

// words that match nearly every description, so they would rank nothing
const skippedWords = new Set([
  'a',
  'an',
  'and',
  'for',
  'from',
  'in',
  'is',
  'it',
  'my',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

// The names of the tools that match the query, best first and at most `limit` of them. A tool that
// matches no word of the query is left out, and 2 tools with one score keep the list's order.
export function pickSearchMatches(
  query: string,
  tools: readonly SearchableTool[],
  limit: number,
): string[] {
  const queryWords = splitWords(query).filter((word) => !skippedWords.has(word));

  return tools
    .map((tool, place) => ({ name: tool.name, place, score: scoreTool(tool, queryWords) }))
    .filter((scored) => scored.score > 0)
    .toSorted((first, second) => second.score - first.score || first.place - second.place)
    .slice(0, limit)
    .map((scored) => scored.name);
}

// Splits camelCase too, so an argument named startsAt holds the word "starts".
function splitWords(text: string): string[] {
  return text
    .replaceAll(/(?<before>[a-z0-9])(?<capital>[A-Z])/gu, '$<before> $<capital>')
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word.length > 0);
}

const modelNamePrefix = 'mcp__nixie__';

// Each query word scores the fields it matches: a word of the tool's name counts most, then an
// argument's name, then a word of its description or hint.
const fieldWeights = { name: 3, argument: 2, text: 1 } as const;

function scoreTool(tool: SearchableTool, queryWords: readonly string[]): number {
  const nameWords = splitWords(tool.name.replace(modelNamePrefix, ''));
  const argumentWords = tool.argumentNames.flatMap((name) => splitWords(name));
  const textWords = splitWords(`${tool.description} ${tool.hint ?? ''}`);

  return queryWords.reduce(
    (score, word) =>
      score +
      (hasWord(nameWords, word) ? fieldWeights.name : 0) +
      (hasWord(argumentWords, word) ? fieldWeights.argument : 0) +
      (hasWord(textWords, word) ? fieldWeights.text : 0),
    0,
  );
}

function hasWord(words: readonly string[], word: string): boolean {
  return words.some((candidate) => isWordMatch(candidate, word));
}

// A word matches an equal word, or a longer word that starts with it when it has at least this many
// letters, so "emails" finds "email" and "ater" never finds "water".
const minStemLength = 4;

function isWordMatch(first: string, second: string): boolean {
  if (first === second) {
    return true;
  }

  const [shorter, longer] = first.length < second.length ? [first, second] : [second, first];

  return shorter.length >= minStemLength && longer.startsWith(shorter);
}

import type { ToolSpec } from '@heynixie/agent';
import { isRecord } from '@zgeoff/std';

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
  tools: readonly ToolSpec[],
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

// Each query word scores the fields it matches: a word of the tool's name counts most, then an
// argument's name, then a word of its description.
const fieldWeights = { name: 3, argument: 2, text: 1 } as const;

function scoreTool(tool: ToolSpec, queryWords: readonly string[]): number {
  const nameWords = splitWords(tool.name);
  const argumentWords = listArguments(tool).flatMap((name) => splitWords(name));
  const textWords = splitWords(tool.description);

  return queryWords.reduce(
    (score, word) =>
      score +
      (hasWord(nameWords, word) ? fieldWeights.name : 0) +
      (hasWord(argumentWords, word) ? fieldWeights.argument : 0) +
      (hasWord(textWords, word) ? fieldWeights.text : 0),
    0,
  );
}

function listArguments(tool: ToolSpec): readonly string[] {
  const properties = tool.inputSchema['properties'];

  return isRecord(properties) ? Object.keys(properties) : [];
}

function hasWord(words: readonly string[], word: string): boolean {
  return words.some((candidate) => isWordMatch(candidate, word));
}

// a word found inside another, as "ater" in "water", rarely shares its meaning, so only a stem at
// the start counts
const minStemLength = 4;

function isWordMatch(first: string, second: string): boolean {
  if (first === second) {
    return true;
  }

  const [shorter, longer] = first.length < second.length ? [first, second] : [second, first];

  return shorter.length >= minStemLength && longer.startsWith(shorter);
}

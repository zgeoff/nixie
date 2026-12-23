// A tool as a search reads it.
export interface SearchableTool {
  readonly name: string;
  readonly description: string;
  readonly argumentNames: readonly string[];

  // The line about what the tool belongs to, or null when nothing gives one.
  readonly about: string | null;
}

// Words that match nearly every description, so they would rank nothing.
const SKIPPED_WORDS: ReadonlySet<string> = new Set([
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
): readonly string[] {
  const queryWords = splitWords(query).filter((word) => !SKIPPED_WORDS.has(word));

  return tools
    .map((tool, place) => ({ name: tool.name, place, score: scoreTool(tool, queryWords) }))
    .filter((scored) => scored.score > 0)
    .toSorted((first, second) => second.score - first.score || first.place - second.place)
    .slice(0, limit)
    .map((scored) => scored.name);
}

// Splits camelCase too, so an argument named startsAt holds the word "starts".
function splitWords(text: string): readonly string[] {
  return text
    .replaceAll(/(?<before>[a-z0-9])(?<capital>[A-Z])/gu, '$<before> $<capital>')
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter((word) => word.length > 0);
}

// Each query word scores the fields it matches: a word of the tool's name counts most, then an
// argument's name, then a word of its description or of the line about it.
const FIELD_WEIGHTS = { name: 3, argument: 2, text: 1 } as const;

function scoreTool(tool: SearchableTool, queryWords: readonly string[]): number {
  const nameWords = splitWords(tool.name);
  const argumentWords = tool.argumentNames.flatMap((name) => splitWords(name));
  const textWords = splitWords(`${tool.description} ${tool.about ?? ''}`);

  return queryWords.reduce(
    (score, word) =>
      score +
      (hasWord(nameWords, word) ? FIELD_WEIGHTS.name : 0) +
      (hasWord(argumentWords, word) ? FIELD_WEIGHTS.argument : 0) +
      (hasWord(textWords, word) ? FIELD_WEIGHTS.text : 0),
    0,
  );
}

function hasWord(words: readonly string[], word: string): boolean {
  return words.some((candidate) => isWordMatch(candidate, word));
}

// A word found inside another, as "ater" in "water", rarely shares its meaning, so only a stem at
// the start counts.
const MIN_STEM_LENGTH = 4;

function isWordMatch(first: string, second: string): boolean {
  if (first === second) {
    return true;
  }

  const [shorter, longer] = first.length < second.length ? [first, second] : [second, first];

  return shorter.length >= MIN_STEM_LENGTH && longer.startsWith(shorter);
}

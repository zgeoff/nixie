import type { ToolOutcome, ToolSpec } from '@heynixie/agent';
import { z } from 'zod';
import { DEFAULT_SEARCH_LIMIT } from './constants.ts';
import { pickSearchMatches } from './pick-search-matches.ts';

const searchInput = z.strictObject({
  query: z.string().min(1),
  limit: z.int().min(1).optional(),
});

// Finds deferred tools among those the thread holds now, and loads them.
export function runToolSearch(tools: readonly ToolSpec[], input: unknown): ToolOutcome {
  const parsed = searchInput.safeParse(input);

  if (!parsed.success) {
    return {
      kind: 'invalid',
      text: 'The input was refused: give a query, and a limit of 1 or more or none.',
      isError: true,
      sources: [],
      isPrivate: false,
    };
  }

  const found = pickSearchMatches(
    parsed.data.query,
    tools.filter((tool) => tool.isDeferred === true),
    parsed.data.limit ?? DEFAULT_SEARCH_LIMIT,
  );

  return {
    kind: 'done',
    text: JSON.stringify({ tools: found }),
    isError: false,
    sources: [],
    isPrivate: false,
    loads: found,
  };
}

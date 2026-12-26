import type { JourneyTurn } from './write-journey-model.ts';

// The answer that loads the named tools, which a turn needs before its first call of a waiting one.
export function buildSearchTurn(names: readonly string[]): JourneyTurn {
  return () => ({
    blocks: [
      {
        type: 'tool_use',
        id: 'toolu_search',
        name: 'tool_search',
        input: { query: names.join(' '), limit: names.length },
      },
    ],
    stopReason: 'tool_use',
  });
}

import { expect, test } from 'bun:test';
import { buildSearchTurn } from './build-search-turn.ts';

test('it searches for as many tools as it names', () => {
  expect(buildSearchTurn(['code_run', 'files_send'])('{}')).toStrictEqual({
    blocks: [
      {
        type: 'tool_use',
        id: 'toolu_search',
        name: 'tool_search',
        input: { query: 'code_run files_send', limit: 2 },
      },
    ],
    stopReason: 'tool_use',
  });
});

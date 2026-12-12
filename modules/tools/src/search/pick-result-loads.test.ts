import { expect, test } from 'bun:test';
import { pickResultLoads } from './pick-result-loads';

test.each<{ row: string; tool: string; tools: string[]; expected: string[] | null }>([
  {
    row: "a search's result",
    tool: 'tool.search',
    tools: ['mcp__nixie__seeds_order'],
    expected: ['mcp__nixie__seeds_order'],
  },
  { row: 'a search that found nothing', tool: 'tool.search', tools: [], expected: [] },
  {
    row: "another tool's result",
    tool: 'beds.read',
    tools: ['mcp__nixie__seeds_order'],
    expected: null,
  },
])('it reads the loads of $row', (testCase) => {
  const settled = {
    outcome: 'result' as const,
    actionID: null,
    sources: { tools: 'owner_data' as const },
    content: { tools: testCase.tools },
    reply: { kind: 'typed' as const, result: { tools: testCase.tools }, images: [] },
  };

  expect(pickResultLoads(testCase.tool, settled)).toStrictEqual(testCase.expected);
});

test('it reads no loads from a search that was refused', () => {
  const settled = {
    outcome: 'error' as const,
    actionID: null,
    sources: { message: 'owner_data' as const },
    content: { message: 'The query is empty.' },
    reply: { kind: 'text' as const, text: 'The query is empty.', isError: true },
  };

  expect(pickResultLoads('tool.search', settled)).toBeNull();
});

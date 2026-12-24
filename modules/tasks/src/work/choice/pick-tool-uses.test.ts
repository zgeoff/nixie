import { expect, test } from 'bun:test';
import { pickToolUses } from './pick-tool-uses.ts';

test.each([
  { title: 'the name of the tool', asked: { web_get: 5 } },
  { title: 'the operation of the tool', asked: { 'web.get': 5 } },
  { title: 'both, with the lower cap', asked: { web_get: 5, 'web.get': 9 } },
])('it caps one operation from $title', (row) => {
  const tools = [
    { name: 'web_get', operation: 'web.get', broughtBy: null, canRun: true },
    { name: 'garden_dig', operation: 'garden.dig', broughtBy: 'mcp', canRun: true },
  ];

  expect(pickToolUses(row.asked, tools, null)).toStrictEqual({
    kind: 'uses',
    uses: { 'web.get': 5 },
  });
});

test('it names each cap on a tool that the task does not get', () => {
  const tools = [
    { name: 'web_get', operation: 'web.get', broughtBy: null, canRun: true },
    { name: 'garden_dig', operation: 'garden.dig', broughtBy: 'mcp', canRun: true },
  ];

  expect(pickToolUses({ web_get: 5, garden_dig: 1, shed: 2 }, tools, ['web'])).toStrictEqual({
    kind: 'unknown',
    unknown: ['garden_dig', 'shed'],
  });
});

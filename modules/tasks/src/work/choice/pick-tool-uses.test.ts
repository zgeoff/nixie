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

  expect(pickToolUses(row.asked, { tools, kept: {} }, null)).toStrictEqual({
    kind: 'uses',
    uses: { 'web.get': 5 },
  });
});

test('it names each cap on a tool that the task does not get', () => {
  const tools = [
    { name: 'web_get', operation: 'web.get', broughtBy: null, canRun: true },
    { name: 'garden_dig', operation: 'garden.dig', broughtBy: 'mcp', canRun: true },
  ];

  expect(
    pickToolUses({ web_get: 5, garden_dig: 1, shed: 2 }, { tools, kept: {} }, ['web']),
  ).toStrictEqual({
    kind: 'unknown',
    unknown: ['garden_dig', 'shed'],
  });
});

test('it keeps a cap that the task has on a tool that is away', () => {
  const facts = { tools: [], kept: { 'garden.dig': 1 } };

  expect(pickToolUses({ 'garden.dig': 1 }, facts, ['garden'])).toStrictEqual({
    kind: 'uses',
    uses: { 'garden.dig': 1 },
  });
});

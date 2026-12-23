import { expect, test } from 'bun:test';
import { isStartingLoaded } from './is-starting-loaded.ts';

test.each([
  { row: 'a named operation', startsLoaded: ['garden.dig'], expected: true },
  { row: 'one that the list leaves out', startsLoaded: ['garden.sow'], expected: false },
  { row: 'any plain one when all start loaded', startsLoaded: 'all', expected: true },
] as const)('it answers $expected for $row', (testCase) => {
  const listing = { operation: 'garden.dig', input: { type: 'object' } };

  expect(isStartingLoaded(testCase.startsLoaded, listing)).toBe(testCase.expected);
});

test('it holds back a tool that takes a trigger when all start loaded', () => {
  const listing = {
    operation: 'garden.wait',
    input: { properties: { until: { field: 'trigger' } } },
  };

  expect(isStartingLoaded('all', listing)).toBe(false);
});

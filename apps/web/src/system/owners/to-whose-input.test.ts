import { expect, test } from 'bun:test';
import { toWhoseInput } from './to-whose-input.ts';

test.each([
  { name: 'every agent', whose: undefined, input: {} },
  { name: 'system items', whose: 'system', input: { whose: 'system' } },
  { name: 'one agent', whose: 'first', input: { whose: { agentID: 'first' } } },
])('it asks a list for $name', (row) => {
  expect(toWhoseInput(row.whose)).toStrictEqual(row.input);
});

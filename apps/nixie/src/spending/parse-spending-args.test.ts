import { expect, test } from 'bun:test';
import { parseSpendingArgs } from './parse-spending-args.ts';

test.each([
  { args: [], operation: 'spending.read', input: {} },
  {
    args: ['--charges', 'web.search'],
    operation: 'spending.list-charges',
    input: { tool: 'web.search', period: 'day' },
  },
  {
    args: ['--charges', 'web.search', '--period', 'month'],
    operation: 'spending.list-charges',
    input: { tool: 'web.search', period: 'month' },
  },
] as const)('it runs $operation for the flags $args', (row) => {
  expect(parseSpendingArgs(row.args)).toStrictEqual({ operation: row.operation, input: row.input });
});

test.each([
  { args: ['web.search'] },
  { args: ['--period', 'day'] },
  { args: ['--charges', ''] },
  { args: ['--charges', 'web.search', '--period', 'year'] },
  { args: ['--set', '5'] },
])('it calls $args a usage mistake', (row) => {
  expect(parseSpendingArgs(row.args)).toBeNull();
});

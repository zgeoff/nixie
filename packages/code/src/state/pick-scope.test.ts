import { expect, test } from 'bun:test';
import { pickScope } from './pick-scope.ts';

test.each([
  { context: { taskID: 'weekly-harvest' }, expected: 'task/weekly-harvest' },
  { context: { jobID: 'seed-swap' }, expected: 'job/seed-swap' },
  { context: {}, expected: 'conversation' },
])('it picks $expected for a caller with that context', (row) => {
  expect(pickScope(row.context)).toBe(row.expected);
});

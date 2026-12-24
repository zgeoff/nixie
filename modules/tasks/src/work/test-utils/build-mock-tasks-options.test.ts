import { expect, test } from 'bun:test';
import { buildMockTasksOptions } from './build-mock-tasks-options.ts';

test('it takes an option in place of its own', () => {
  expect(buildMockTasksOptions({ wakeLimit: 3 }).wakeLimit).toBe(3);
});

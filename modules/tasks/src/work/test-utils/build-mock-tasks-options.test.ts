import { expect, test } from 'bun:test';
import { buildMockTasksOptions } from './build-mock-tasks-options.ts';

test('it takes an option in place of its own', () => {
  expect(buildMockTasksOptions({ ownerName: 'Robin' }).ownerName).toBe('Robin');
});

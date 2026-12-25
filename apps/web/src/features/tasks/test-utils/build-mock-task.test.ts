import { expect, test } from 'bun:test';
import { buildMockTask } from './build-mock-task.ts';

test('it builds an open task with the parts you name', () => {
  expect(buildMockTask({ name: 'Sow the peas' })).toMatchObject({
    name: 'Sow the peas',
    state: 'waiting',
    endedAtMs: null,
  });
});

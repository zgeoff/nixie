import { expect, test } from 'bun:test';
import { formatTaskState, isStoppable } from './format-task-state.ts';

test.each([
  ['running', 'at work', true],
  ['idle', 'waiting for its next scheduled run', true],
  ['limited', 'paused at its limit until you raise it', true],
  ['done', 'done', false],
  ['failed', 'failed', false],
  ['interrupted', 'interrupted', false],
  ['stopped', 'stopped', false],
] as const)('it describes a %s task as %p, stoppable %p', (state, described, stoppable) => {
  expect({ described: formatTaskState(state), stoppable: isStoppable(state) }).toStrictEqual({
    described,
    stoppable,
  });
});

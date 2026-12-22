import { expect, test } from 'bun:test';
import { formatTaskState, isStoppable } from './format-task-state.ts';

test.each([
  ['running', 'at work', true],
  ['waiting', 'waiting', true],
  ['paused', 'paused', true],
  ['limited', 'paused at its limit until you raise it', true],
  ['done', 'done', false],
  ['failed', 'failed', false],
  ['stopped', 'stopped', false],
  ['ended', 'ended by itself', false],
  ['skipped', 'skipped its only time', false],
] as const)('it describes a %s task as %p, stoppable %p', (state, described, stoppable) => {
  expect({ described: formatTaskState(state), stoppable: isStoppable(state) }).toStrictEqual({
    described,
    stoppable,
  });
});

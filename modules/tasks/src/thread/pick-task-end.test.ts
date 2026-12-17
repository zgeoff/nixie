import { expect, test } from 'bun:test';
import type { TurnOutcome } from '@heynixie/agent';
import { pickTaskEnd } from './pick-task-end.ts';

test('it ends a finished task with its final reply as the report', () => {
  expect(pickTaskEnd('finished', 'Kettles', 'The steel one.')).toStrictEqual({
    state: 'done',
    notice: 'Report from the task "Kettles":\n\nThe steel one.',
  });
});

test('it ends a finished task with no final reply in silence', () => {
  expect(pickTaskEnd('finished', 'Kettles', null)).toStrictEqual({ state: 'done', notice: null });
});

test('it tells the main thread why a failed task failed', () => {
  expect(pickTaskEnd('failed', 'Kettles', 'The key was refused.')).toStrictEqual({
    state: 'failed',
    notice: 'The task "Kettles" failed and did no more work.\n\nThe key was refused.',
  });
});

test.each<[TurnOutcome, 'failed' | 'interrupted']>([
  ['limit', 'failed'],
  ['interrupted', 'interrupted'],
])('it tells the main thread of a task whose turn ended at %s', (outcome, state) => {
  expect(pickTaskEnd(outcome, 'Kettles', null)).toStrictEqual({
    state,
    notice: expect.stringContaining('The task "Kettles"'),
  });
});

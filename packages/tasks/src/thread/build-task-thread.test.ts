import { expect, test } from 'bun:test';
import { buildLiveTurns } from './build-live-turns.ts';
import { buildTaskThread } from './build-task-thread.ts';

test("it gives a task's thread the system prompt the distribution passes", () => {
  const thread = buildTaskThread(
    {
      system: 'You work alone on one brief.',
      dispatchFor: () => () => Promise.resolve({ kind: 'stopped' }),
      deliver: () => ({ kind: 'accepted', receipt: 'main' }),
      tools: [],
      turns: buildLiveTurns(),
    },
    { taskID: 'task-1', tools: [], runEventID: 'run-1' },
  );

  expect(thread.system).toBe('You work alone on one brief.');
});

test("it leaves a task's system prompt to the loop when the distribution passes none", () => {
  const thread = buildTaskThread(
    {
      dispatchFor: () => () => Promise.resolve({ kind: 'stopped' }),
      deliver: () => ({ kind: 'accepted', receipt: 'main' }),
      tools: [],
      turns: buildLiveTurns(),
    },
    { taskID: 'task-1', tools: [], runEventID: 'run-1' },
  );

  expect('system' in thread).toBeFalse();
});

import { expect, test } from 'bun:test';
import { buildLiveTurns } from './build-live-turns.ts';
import { buildTaskThread } from './build-task-thread.ts';

test("it gives a task's thread the system prompt the distribution renders from its name and brief", () => {
  const thread = buildTaskThread(
    {
      system: (task) => `You are ${task.name}, working on: ${task.brief}`,
      dispatchFor: () => () => Promise.resolve({ kind: 'stopped' }),
      deliver: () => ({ kind: 'accepted', receipt: 'main' }),
      tools: [],
      turns: buildLiveTurns(),
    },
    {
      taskID: 'task-1',
      name: 'Seed order',
      brief: 'Compare three seed catalogues.',
      tools: [],
      runEventID: 'run-1',
    },
  );

  expect(thread.system).toBe('You are Seed order, working on: Compare three seed catalogues.');
});

test("it leaves a task's system prompt to the loop when the distribution passes none", () => {
  const thread = buildTaskThread(
    {
      dispatchFor: () => () => Promise.resolve({ kind: 'stopped' }),
      deliver: () => ({ kind: 'accepted', receipt: 'main' }),
      tools: [],
      turns: buildLiveTurns(),
    },
    { taskID: 'task-1', name: 'Seed order', brief: '', tools: [], runEventID: 'run-1' },
  );

  expect('system' in thread).toBeFalse();
});

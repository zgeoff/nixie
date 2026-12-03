import { expect, test } from 'bun:test';
import { waitForTask } from './wait-for-task';

function setupTest() {
  const state = { nowMs: 0, reads: 0 };

  const clock = {
    nowMs: () => state.nowMs,
    sleep: (durationMs: number) => {
      state.nowMs += durationMs;

      return Promise.resolve();
    },
  };

  return { state, clock };
}

test('#waitForTask returns the list and the matched task once the task reaches the state', async () => {
  const ctx = setupTest();

  const lists = [
    [{ taskID: 'tsk-heron', name: 'Heron count', state: 'running', records: ['task.created'] }],
    [
      {
        taskID: 'tsk-heron',
        name: 'Heron count',
        state: 'waiting',
        records: ['task.created', 'task.step_committed'],
      },
      { taskID: 'tsk-egret', name: 'Egret count', state: 'running', records: ['task.created'] },
    ],
  ];

  const listed = await waitForTask(
    () => {
      ctx.state.reads += 1;

      return Promise.resolve({ tasks: lists.shift() ?? [] });
    },
    { name: 'Heron count', state: 'waiting', record: 'task.step_committed', waitMs: 5000 },
    ctx.clock,
  );

  expect({ listed, reads: ctx.state.reads }).toStrictEqual({
    listed: {
      tasks: [
        {
          taskID: 'tsk-heron',
          name: 'Heron count',
          state: 'waiting',
          records: ['task.created', 'task.step_committed'],
        },
        { taskID: 'tsk-egret', name: 'Egret count', state: 'running', records: ['task.created'] },
      ],
      task: {
        taskID: 'tsk-heron',
        name: 'Heron count',
        state: 'waiting',
        records: ['task.created', 'task.step_committed'],
      },
    },
    reads: 2,
  });
});

test('#waitForTask reads once and fails with check-failed when it is given no wait', async () => {
  const ctx = setupTest();

  const result = waitForTask(
    () => {
      ctx.state.reads += 1;

      return Promise.resolve({
        tasks: [
          { taskID: 'tsk-heron', name: 'Heron count', state: 'running', records: ['task.created'] },
        ],
      });
    },
    { name: 'Heron count', state: 'waiting', record: 'task.step_committed' },
    ctx.clock,
  );

  expect(result).rejects.toMatchObject({
    code: 'check-failed',
    message: 'the task Heron count is running, not waiting',
  });

  await Promise.allSettled([result]);

  expect(ctx.state.reads).toBe(1);
});

test('#waitForTask fails with check-failed once the wait runs out', () => {
  const ctx = setupTest();

  const result = waitForTask(
    () => Promise.resolve({ tasks: [] }),
    { name: 'Heron count', state: 'waiting', record: 'task.step_committed', waitMs: 1000 },
    ctx.clock,
  );

  expect(result).rejects.toMatchObject({
    code: 'check-failed',
    message: 'tasks named Heron count: 0, not 1',
  });
});

test('#waitForTask refuses a match that arrives after the wait', () => {
  const ctx = setupTest();

  const result = waitForTask(
    () => {
      ctx.state.nowMs += 500;

      return Promise.resolve({
        tasks: [
          {
            taskID: 'tsk-heron',
            name: 'Heron count',
            state: 'waiting',
            records: ['task.created', 'task.step_committed'],
          },
        ],
      });
    },
    { name: 'Heron count', state: 'waiting', record: 'task.step_committed', waitMs: 10 },
    ctx.clock,
  );

  expect(result).rejects.toMatchObject({
    code: 'check-failed',
    message: 'the match came 490 ms after the 10 ms wait ran out',
  });
});

test('#waitForTask never sleeps past the wait', async () => {
  const ctx = setupTest();

  const result = waitForTask(
    () => {
      ctx.state.reads += 1;

      return Promise.resolve({ tasks: [] });
    },
    { name: 'Heron count', state: 'waiting', record: 'task.step_committed', waitMs: 50 },
    ctx.clock,
  );

  await Promise.allSettled([result]);

  expect(ctx.state).toStrictEqual({ nowMs: 50, reads: 2 });
});

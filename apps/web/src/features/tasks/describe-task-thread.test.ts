import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeTaskThread } from './describe-task-thread.ts';

test.each([
  ['tasks/task-1', { label: 'the task “Seed order”', to: '/tasks/task-1' }],
  ['tasks/task-1/run-4', { label: 'the task “Seed order”', to: '/tasks/task-1' }],
  ['tasks/task-2', { label: 'a task that was since forgotten', to: '/tasks/task-2' }],
  ['conversation', null],
])('it names the task that the thread %s works for, with its page', async (threadID, origin) => {
  const stub = buildStubNixie({
    'tasks.list': {
      tasks: [
        {
          taskID: 'task-1',
          name: 'Seed order',
          isOngoing: false,
          state: 'done',
          tools: [],
          startsOn: null,
          nextAtMs: null,
          triggerID: null,
          report: null,
          problem: null,
          createdAtMs: 0,
          endedAtMs: 0,
        },
      ],
    },
  });

  const described = await describeTaskThread({ threadID }, (name, input) =>
    runRead(stub.nixie, name, input),
  );

  expect(described).toStrictEqual(origin);
});

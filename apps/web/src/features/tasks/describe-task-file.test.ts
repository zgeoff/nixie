import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeTaskFile } from './describe-task-file.ts';

test.each([
  ['tasks/task-1', { label: 'From the task “Seed order”', to: '/tasks/task-1' }],
  ['tasks/task-1/run-4', { label: 'From the task “Seed order”', to: '/tasks/task-1' }],
  ['tasks/task-2', { label: 'From a task that was since forgotten', to: '/tasks/task-2' }],
  ['conversation', null],
  [null, null],
])('it names the task whose thread is %s, and links to its page', async (threadID, origin) => {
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

  const described = await describeTaskFile(
    { file: 'file-1', name: 'seeds.csv', threadID, madeWith: null },
    (name, input) => runRead(stub.nixie, name, input),
  );

  expect(described).toStrictEqual(origin);
});

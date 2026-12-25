import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeTaskThread } from './describe-task-thread.ts';
import { buildMockTask } from './test-utils/build-mock-task.ts';

test.each([
  [
    'tasks/task-1',
    1200,
    {
      label: 'the task “Seed order”',
      to: '/tasks/task-1?thread=tasks%2Ftask-1',
      hash: 'at-1200',
    },
  ],
  [
    'tasks/task-1/run-4',
    null,
    { label: 'the task “Seed order”', to: '/tasks/task-1?thread=tasks%2Ftask-1%2Frun-4' },
  ],
  ['tasks/task-2', 1200, null],
  ['conversation', 1200, null],
])('it links %s at %p to that thread on the page of its task', async (threadID, atMs, origin) => {
  const stub = buildStubNixie({
    'tasks.list': { otherWork: [], tasks: [buildMockTask({ name: 'Seed order' })] },
  });

  const described = await describeTaskThread({ threadID, atMs }, (name, input) =>
    runRead(stub.nixie, name, input),
  );

  expect(described).toStrictEqual(origin);
});

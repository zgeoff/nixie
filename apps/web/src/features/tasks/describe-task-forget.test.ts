import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeTaskForget } from './describe-task-forget.ts';
import { buildMockWholeTask } from './test-utils/build-mock-whole-task.ts';

test('it says what goes with a task, and who no longer waits for it', async () => {
  const stub = buildStubNixie({
    'tasks.read': buildMockWholeTask({
      endedAtMs: 1_800_000_000_000,
      waitedForBy: [{ taskID: 'task-2', name: 'Harbour log' }],
    }),
  });

  const described = await describeTaskForget({ type: 'tasks.task', id: 'task-1' }, (name, input) =>
    runRead(stub.nixie, name, input),
  );

  expect(described?.lines.map((line) => line.sentence)).toStrictEqual([
    'Its brief, everything it read and said, and its reports go, also from the conversation.',
    'Harbour log no longer waits for its answer.',
  ]);
});

test('it says nothing of a subject that is no task', async () => {
  const stub = buildStubNixie({});

  const described = await describeTaskForget(
    { type: 'notebook.note', id: 'note-1' },
    (name, input) => runRead(stub.nixie, name, input),
  );

  expect(described).toBeNull();
});

import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { readPastThread } from './read-past-thread.ts';
import { buildMockRun } from './test-utils/build-mock-run.ts';

test('it reads the runs that ended since, page by page, until one was open at the time', async () => {
  const stub = buildStubNixie({});
  const newer = buildMockRun({ threadID: 'tasks/task-1/start-9', openedAtMs: 800, endedAtMs: 900 });
  const older = buildMockRun({ threadID: 'tasks/task-1/start-2', openedAtMs: 100, endedAtMs: 200 });

  stub.updateValueByInput('tasks.runs', (input) =>
    pickField(input, 'cursor') === '9'
      ? { runs: [older], passed: [], cursor: '2' }
      : { runs: [newer], passed: [], cursor: '9' },
  );

  const threadID = await readPastThread(stub.nixie, 'task-1', 150);

  expect({ threadID, inputs: stub.calls.map((call) => call.input) }).toStrictEqual({
    threadID: 'tasks/task-1/start-2',
    inputs: [
      { taskID: 'task-1', since: 150 },
      { taskID: 'task-1', since: 150, cursor: '9' },
    ],
  });
});

test('it finds no thread when no ended run was open at the time', async () => {
  const stub = buildStubNixie({ 'tasks.runs': { runs: [], passed: [], cursor: null } });

  const threadID = await readPastThread(stub.nixie, 'task-1', 150);

  expect(threadID).toBeNull();
});

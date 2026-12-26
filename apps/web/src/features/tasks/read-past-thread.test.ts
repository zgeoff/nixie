import { expect, test } from 'bun:test';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { readPastThread } from './read-past-thread.ts';
import { buildMockRun } from './test-utils/build-mock-run.ts';

test('it finds the thread of the first run that ended since, on the last page', async () => {
  const stub = buildStubNixie({});
  const newer = buildMockRun({ threadID: 'tasks/task-1/start-9', openedAtMs: 800, endedAtMs: 900 });
  const older = buildMockRun({ threadID: 'tasks/task-1/start-2', openedAtMs: 100, endedAtMs: 200 });

  stub.updateValueByInput('tasks.runs', (input) =>
    pickField(input, 'cursor') === '9'
      ? { runs: [older], passed: [], cursor: null }
      : { runs: [newer], passed: [], cursor: '9' },
  );

  const place = await readPastThread(
    stub.nixie,
    { taskID: 'task-1', sentAtMs: 150, messageID: 'msg', queuedText: null },
    { run: null, isOngoing: false },
  );

  expect({ place, inputs: stub.calls.map((call) => call.input) }).toStrictEqual({
    place: { threadID: 'tasks/task-1/start-2', atMs: 150 },
    inputs: [
      { taskID: 'task-1', since: 150 },
      { taskID: 'task-1', since: 150, cursor: '9' },
    ],
  });
});

test('it finds no thread when no run has ended since', async () => {
  const stub = buildStubNixie({ 'tasks.runs': { runs: [], passed: [], cursor: null } });

  const place = await readPastThread(
    stub.nixie,
    { taskID: 'task-1', sentAtMs: 150, messageID: 'msg', queuedText: null },
    { run: null, isOngoing: false },
  );

  expect(place).toBeNull();
});

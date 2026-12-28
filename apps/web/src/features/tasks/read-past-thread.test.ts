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

  stub.updateValue('threads.read', {
    entries: [
      {
        messageID: 'msg',
        atMs: 150,
        who: 'others',
        sentBy: { thread: 'conversation' },
        text: 'Water now.',
        isCut: false,
      },
    ],
    next: null,
  });

  const place = await readPastThread(
    stub.nixie,
    { taskID: 'task-1', sentAtMs: 150, messageID: 'msg' },
    { run: null, isOngoing: false },
  );

  expect({ place, inputs: stub.calls.map((call) => call.input) }).toStrictEqual({
    place: { threadID: 'tasks/task-1/start-2', atMs: 150 },
    inputs: [
      { taskID: 'task-1', since: 150 },
      { taskID: 'task-1', since: 150, cursor: '9' },
      { threadID: 'tasks/task-1/start-2', from: 150, to: 151, include: ['others'] },
    ],
  });
});

test('it finds no thread when no run has ended since', async () => {
  const stub = buildStubNixie({ 'tasks.runs': { runs: [], passed: [], cursor: null } });

  const place = await readPastThread(
    stub.nixie,
    { taskID: 'task-1', sentAtMs: 150, messageID: 'msg' },
    { run: null, isOngoing: false },
  );

  expect(place).toBeNull();
});

test.each([0, 2])(
  'it gives no anchor for a queued send with %i possible deliveries',
  async (count) => {
    const stub = buildStubNixie({
      'tasks.runs': { runs: [buildMockRun({ openedAtMs: 300 })], passed: [], cursor: null },
      'threads.read': {
        entries: ['one', 'two'].slice(0, count).map((messageID) => ({
          messageID,
          atMs: 300,
          who: 'others' as const,
          sentBy: { thread: 'conversation' },
          text: 'Water now.',
          isCut: false,
        })),
        next: null,
      },
    });

    const place = await readPastThread(
      stub.nixie,
      { taskID: 'task-1', sentAtMs: 150, messageID: null },
      { run: null, isOngoing: false },
    );

    expect(place).toBeNull();
  },
);

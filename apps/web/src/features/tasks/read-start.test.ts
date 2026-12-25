import { expect, test } from 'bun:test';
import { waitFor } from '@zgeoff/testing';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { readStart } from './read-start.ts';
import { buildMockRun } from './test-utils/build-mock-run.ts';

test('it looks through the pages of a task for the start on a thread, then reads its whole report', async () => {
  const stub = buildStubNixie({
    'tasks.runs': { runs: [buildMockRun({ runID: 'run-9' })], passed: [], cursor: 'older' },
  });

  const first = stub.hold('tasks.runs');
  const reading = readStart(stub.nixie, { taskID: 'task-1', threadID: 'tasks/task-1/start-2' });

  await waitFor(() => {
    expect(stub.calls).toHaveLength(1);
  });

  const second = stub.hold('tasks.runs');

  first.resolve();

  await waitFor(() => {
    expect(stub.calls).toHaveLength(2);
  });

  const wanted = buildMockRun({ runID: 'run-2', threadID: 'tasks/task-1/start-2' });

  stub.updateValue('tasks.runs', { runs: [wanted], passed: [], cursor: null });
  second.resolve();

  const start = await reading;

  expect({ start, inputs: stub.calls.map((call) => call.input) }).toStrictEqual({
    start: wanted,
    inputs: [{ taskID: 'task-1' }, { taskID: 'task-1', cursor: 'older' }, { runID: 'run-2' }],
  });
});

test('it finds nothing for a thread that no ended start had', async () => {
  const stub = buildStubNixie({
    'tasks.runs': { runs: [buildMockRun()], passed: [], cursor: null },
  });

  const start = await readStart(stub.nixie, { taskID: 'task-1', threadID: 'tasks/task-1/other' });

  expect(start).toBeNull();
});

import { expect, test } from 'bun:test';
import { readRecords } from '@heynixie/log/records';
import { seedWorkerRun } from './seed-worker-run';
import { startTestTasks } from './start-test-tasks';

test('it leaves the start, turn and end of a worker run, with the answer as the turn text', async () => {
  const tasks = await startTestTasks();

  const seeded = await seedWorkerRun(tasks.context, {
    thread: 'conversation',
    text: 'Three cafes open before seven.',
    turnDollars: 0.01,
  });

  const entries = await readRecords(tasks.context.log, { afterSequence: 0 });

  expect(
    entries
      .filter((entry) => entry.record.kind.startsWith('worker.'))
      .map((entry) => [
        entry.record.kind,
        entry.record.payload['workerRunID'],
        entry.record.erasable,
      ]),
  ).toStrictEqual([
    ['worker.run_started', seeded.workerRunID, { status: 'none' }],
    [
      'worker.turn_ended',
      seeded.workerRunID,
      { status: 'readable', fields: { text: 'Three cafes open before seven.' } },
    ],
    ['worker.run_ended', seeded.workerRunID, { status: 'none' }],
  ]);
});

test('it leaves a gateway charge and the summed dollars on the end, for a gateway-priced worker run of a task run', async () => {
  const tasks = await startTestTasks();

  const seeded = await seedWorkerRun(tasks.context, {
    thread: 'task-1',
    taskRunID: 'run-1',
    text: 'Low tide is at noon.',
    turnDollars: 0.01,
    gatewayDollars: 0.02,
  });

  expect([
    seeded.gatewayCharged?.payload,
    seeded.ended.payload['taskRunID'],
    seeded.ended.payload['used'],
  ]).toStrictEqual([
    { workerRunID: seeded.workerRunID, callID: seeded.callID, taskRunID: 'run-1', dollars: 0.02 },
    'run-1',
    { minutes: 1, turns: 1, tokens: 1500, dollars: 0.03 },
  ]);
});

test('it keeps the detail of a failed worker run as the erasable field of its end', async () => {
  const tasks = await startTestTasks();

  const seeded = await seedWorkerRun(tasks.context, {
    thread: 'conversation',
    text: '',
    turnDollars: 0,
    failure: 'the model answered 403',
  });

  expect([seeded.ended.payload['outcome'], seeded.ended.erasable]).toStrictEqual([
    'model_failed',
    { status: 'readable', fields: { detail: 'the model answered 403' } },
  ]);
});

import { expect, test } from 'bun:test';
import { waitForQueueCheck } from './wait-for-queue-check';

test('it waits for the queue task to acknowledge the outcome of the latest start', async () => {
  const first = [
    { sequence: 1, kind: 'server.started', thread: null, stepKey: null, payload: {} },
    { sequence: 2, kind: 'action.outcome', thread: 'queue-check', stepKey: null, payload: {} },
    { sequence: 3, kind: 'server.started', thread: null, stepKey: null, payload: {} },
  ];

  const second = [
    ...first,
    { sequence: 4, kind: 'action.outcome', thread: 'queue-check', stepKey: null, payload: {} },
  ];

  const other = {
    sequence: 5,
    kind: 'task.step_committed',
    thread: 'conversation',
    stepKey: null,
    payload: { readCursor: 4 },
  };

  const pending = [
    ...second,
    other,
    { ...other, sequence: 6, thread: 'queue-check', payload: { readCursor: 2 } },
  ];

  const committed = [...pending, { ...other, sequence: 7, thread: 'queue-check' }];
  const reads = [first, second, pending, committed];
  let readCount = 0;

  await waitForQueueCheck(() => {
    readCount += 1;

    return Promise.resolve(reads.shift() ?? committed);
  }, 60_000);

  expect(readCount).toBe(4);
});

test('it rejects when no queue check follows the latest start', async () => {
  await expect(
    waitForQueueCheck(
      () =>
        Promise.resolve([
          {
            sequence: 1,
            kind: 'action.outcome',
            thread: 'queue-check',
            stepKey: null,
            payload: {},
          },
          { sequence: 2, kind: 'server.started', thread: null, stepKey: null, payload: {} },
        ]),
      20,
    ),
  ).rejects.toThrowWithMessage(Error, 'condition not met within 20 ms');
});

import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { pickField } from '../../system/utils/pick-field.ts';
import { readSentActions } from './read-sent-actions.ts';

test('it reads every page from the time on, and keeps each message to a task', async () => {
  const stub = buildStubNixie({});

  stub.updateValueByInput('kernel.activity', (input) => {
    const isLast = pickField(input, 'afterSeq') === 7;

    return {
      records: isLast
        ? [buildMockActionRecord({ id: 'action-3', operation: 'tasks.message' })]
        : [
            buildMockActionRecord({ id: 'action-1' }),
            buildMockActionRecord({ id: 'action-2', operation: 'tasks.message' }),
          ],
      nextAfterSeq: 7,
      nextBeforeSeq: null,
      hasMore: !isLast,
      isStoppedEarly: false,
    };
  });

  const records = await readSentActions(
    stub.nixie,
    { threadID: 'conversation', fromMs: 1000 },
    new AbortController().signal,
  );

  const about = { type: 'threads.thread', id: 'conversation' };

  expect({
    records: records.map((record) => record.id),
    inputs: stub.calls.map((call) => call.input),
  }).toStrictEqual({
    records: ['action-2', 'action-3'],
    inputs: [
      { about, fromMs: 1000, limit: 200 },
      { about, fromMs: 1000, limit: 200, afterSeq: 7 },
    ],
  });
});

test('it reads no further page once the caller has left', async () => {
  const stub = buildStubNixie({});

  stub.updateValueByInput('kernel.activity', (input) => ({
    records: [],
    nextAfterSeq: 7,
    nextBeforeSeq: null,
    hasMore: pickField(input, 'afterSeq') === undefined,
    isStoppedEarly: false,
  }));

  const caller = new AbortController();

  const held = stub.hold('kernel.activity');

  const read = readSentActions(
    stub.nixie,
    { threadID: 'conversation', fromMs: 1000 },
    caller.signal,
  );

  caller.abort();
  held.resolve();

  await expect(read).rejects.toThrow();

  expect(stub.calls).toHaveLength(1);
});

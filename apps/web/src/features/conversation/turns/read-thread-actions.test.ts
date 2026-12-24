import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { readThreadActions } from './read-thread-actions.ts';

test('it reads the newest record of each action for the conversation', async () => {
  const stub = buildStubNixie({
    'kernel.activity': {
      records: [
        buildMockActionRecord({ id: 'action-1', result: 'asked' }),
        buildMockActionRecord({ id: 'action-1', result: 'done' }),
      ],
      nextAfterSeq: 9,
      nextBeforeSeq: null,
      hasMore: false,
      isStoppedEarly: false,
    },
  });

  const records = await readThreadActions(stub.nixie, { fromMs: 1000, toMs: 2000 });

  expect({ results: records.map((record) => record.result), calls: stub.calls }).toStrictEqual({
    results: ['done'],
    calls: [
      {
        operation: 'kernel.activity',
        input: {
          about: { type: 'threads.thread', id: 'conversation' },
          fromMs: 1000,
          toMs: 2000,
          limit: 200,
        },
      },
    ],
  });
});

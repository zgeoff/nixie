import { expect, test } from 'bun:test';
import { buildMockActionRecord } from '../../../system/test-utils/build-mock-action-record.ts';
import { buildStubNixie } from '../../../system/test-utils/build-stub-nixie.ts';
import { readThreadActions } from './read-thread-actions.ts';

test('it reads on until the last page', async () => {
  const stub = buildStubNixie({});

  const act: typeof stub.nixie.client.act = (name, input, options) => {
    const isLast = 'afterSeq' in input;

    stub.updateValue('kernel.activity', {
      records: [buildMockActionRecord({ id: isLast ? 'action-201' : 'action-1' })],
      nextAfterSeq: 9,
      nextBeforeSeq: null,
      hasMore: !isLast,
      isStoppedEarly: false,
    });

    return stub.nixie.client.act(name, input, options);
  };

  const nixie = { ...stub.nixie, client: { ...stub.nixie.client, act } };

  const records = await readThreadActions(nixie, { state: 'open' }, 'conversation');

  expect(records.map((record) => record.id)).toStrictEqual(['action-1', 'action-201']);
});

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

  const records = await readThreadActions(stub.nixie, { fromMs: 1000, toMs: 2000 }, 'conversation');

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

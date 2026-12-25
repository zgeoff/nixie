import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { describeMemoryCitations } from './describe-memory-citations.ts';

test('it names the memories that cite what you forget', async () => {
  const stub = buildStubNixie({
    'memory.list-citing': {
      items: [
        { itemID: 'item-1', shortID: 'm-1', gist: 'fern watering' },
        { itemID: 'item-2', shortID: 'm-2', gist: 'spare key' },
      ],
      count: 3,
    },
  });

  const described = await describeMemoryCitations(
    { type: 'threads.message', id: 'message-1' },
    (name, input) => runRead(stub.nixie, name, input),
  );

  expect(described).toStrictEqual({
    lines: [
      {
        sentence: '3 memories cite it, and stay:',
        items: ['fern watering', 'spare key', 'and 1 more'],
      },
    ],
  });
});

test('it says nothing of a record that no memory cites', async () => {
  const stub = buildStubNixie({ 'memory.list-citing': { items: [], count: 0 } });

  const described = await describeMemoryCitations(
    { type: 'threads.message', id: 'message-1' },
    (name, input) => runRead(stub.nixie, name, input),
  );

  expect(described).toBeNull();
});

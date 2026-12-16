import { expect, test } from 'bun:test';
import { buildTestFeature } from './build-test-feature.ts';

test('it keeps each label the write receives and returns the count', async () => {
  const shelf = buildTestFeature('shelf');

  const ctx = {
    attempt: 'a1',
    runId: 'r1',
    actor: { id: 'ada', role: 'owner' },
    signal: AbortSignal.timeout(1000),
  };

  const result = await shelf.ops.write.run({ label: 'seed tray' }, ctx);

  expect({ result, written: shelf.written }).toStrictEqual({
    result: { count: 1 },
    written: ['seed tray'],
  });
});

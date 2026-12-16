import { expect, test } from 'bun:test';
import { buildTestFeature } from './build-test-feature.ts';

function setupTest() {
  return {
    shelf: buildTestFeature('shelf'),
    run: {
      attempt: 'a1',
      runId: 'r1',
      actor: { id: 'ada', role: 'owner' },
      signal: new AbortController().signal,
    },
  };
}

test('it keeps each label the write receives and returns the count', async () => {
  const ctx = setupTest();

  const result = await ctx.shelf.ops.write.run({ label: 'seed tray' }, ctx.run);

  expect({ result, written: ctx.shelf.written }).toStrictEqual({
    result: { count: 1 },
    written: ['seed tray'],
  });
});

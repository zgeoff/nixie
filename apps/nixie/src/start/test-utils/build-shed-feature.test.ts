import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { buildShedFeature } from './build-shed-feature.ts';

async function setupTest() {
  const testHost = await startTestHost({ features: [buildShedFeature()] });

  return { you: testHost.capability() };
}

test('it says what the shed holds when you open it', async () => {
  const ctx = await setupTest();
  const opened = await ctx.you.act('shed.open', {});

  expect(opened).toStrictEqual({
    kind: 'done',
    actionID: expect.any(String),
    sources: [],
    value: { holds: 'a rake' },
  });
});

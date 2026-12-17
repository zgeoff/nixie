import { expect, test } from 'bun:test';
import { startTestHost } from '@heynixie/kernel/test-utils';
import { createFakeClock } from '@zgeoff/testing/clock';
import { buildCodeFeature } from './build-code-feature.ts';

async function setupTest() {
  const feature = buildCodeFeature({
    runner: undefined,
    deliver: () => Promise.reject(new Error('the test sends no file')),
    clock: createFakeClock(),
    homeThreadID: 'conversation',
  });

  const testHost = await startTestHost({
    features: [feature],
    actors: [{ id: 'assistant', label: 'Assistant' }],
  });

  return {
    run: testHost.host.capability({ id: 'assistant', label: 'Assistant' }, ['code.run']),
  };
}

test('it refuses every run, and says nixie has no code image, when none is set', async () => {
  const ctx = await setupTest();
  const result = await ctx.run.act('code.run', { language: 'bash', program: 'true' });

  expect(result).toStrictEqual({
    kind: 'refused',
    actionID: expect.any(String),
    refusal: {
      kind: 'refused',
      message:
        'nixie has no code image here, so it runs no code. Another call gets the same answer.',
    },
  });
});

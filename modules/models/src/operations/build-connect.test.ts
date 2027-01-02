import { expect, test } from 'bun:test';
import { startTestDistribution } from '@heynixie/test-distribution';
import { createModels } from '../create-models.ts';
import { buildTestProvider } from '../test-utils/build-test-provider.ts';
import { EMPTY_MODEL_INSPECTION } from '../test-utils/empty-model-inspection.ts';

function setupTest() {
  return startTestDistribution(() => {
    const models = createModels({ providers: [buildTestProvider({ id: 'orchard' })] });

    return { features: [models.withInspection(EMPTY_MODEL_INSPECTION)] as const };
  });
}

test('it says what to paste when a provider that takes a key gets none', async () => {
  const ctx = await setupTest();
  const refused = await ctx.owner.attempt('models.connect', { provider: 'orchard', label: 'Leaf' });

  expect(refused).toMatchObject({
    kind: 'refused',
    refusal: { kind: 'needs-key', asks: 'Paste a key from the test.' },
  });
});

test.each([
  { problem: 'a short key', provider: 'orchard', key: 'short', kind: 'invalid' },
  { problem: 'a numeric key', provider: 'orchard', key: '0123456789', kind: 'invalid' },
  {
    problem: 'a key with two lines',
    provider: 'orchard',
    key: 'one-key\ntwo-key',
    kind: 'invalid',
  },
  { problem: 'an unknown provider', provider: 'easel', key: 'easel-key-1', kind: 'refused' },
])('it refuses $problem', async (row) => {
  const ctx = await setupTest();

  const refused = await ctx.owner.attempt('models.connect', {
    provider: row.provider,
    key: row.key,
    label: 'Plantings',
  });

  expect(refused.kind).toBe(row.kind);
});
